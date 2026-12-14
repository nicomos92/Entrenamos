import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  PUBLIC_ROUTINE_PDF_BUCKET,
  type ActivePublicRoutineVersion,
  type PublicRoutinePublication,
  DEFAULT_PUBLIC_ROUTINE_PDF_THEME,
  PUBLIC_ROUTINE_SNAPSHOT_VERSION,
  type PublicRoutinePdfTheme,
  type PublicRoutineSnapshot,
} from "@/lib/data/publicRoutine";
import { generatePublicRoutinePdf } from "@/lib/pdf/publicRoutinePdf";

type AdminClient = ReturnType<typeof createAdminClient>;

const LOGO_MAX_BYTES = 3 * 1024 * 1024;
const LOGO_FETCH_TIMEOUT_MS = 5000;
const ALLOWED_LOGO_CONTENT_TYPES = new Set(["image/png", "image/jpeg"]);

/**
 * The logo URL is written by the trainer's browser, so it is treated as
 * untrusted input: only our own Supabase Storage public bucket may be fetched,
 * which keeps publication from becoming a server-side request forgery vector.
 */
function isAllowedLogoUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!supabaseUrl) return false;

    const base = new URL(supabaseUrl);
    if (url.origin !== base.origin) return false;
    return url.pathname.startsWith("/storage/v1/object/public/logos/");
  } catch {
    return false;
  }
}

/**
 * Resolves the trainer logo once per publication so the PDF stays frozen.
 * Any failure returns null: a missing logo must never block publishing.
 */
export async function loadTrainerLogoBytes(logoUrl: string | null): Promise<Buffer | null> {
  if (!logoUrl || !isAllowedLogoUrl(logoUrl)) return null;

  try {
    const response = await fetch(logoUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(LOGO_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return null;

    const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_LOGO_CONTENT_TYPES.has(contentType)) return null;

    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > LOGO_MAX_BYTES) return null;
    return bytes;
  } catch {
    return null;
  }
}

type PublicationRow = {
  id: string;
  routine_id: string;
  trainer_id: string;
  public_token: string;
  active_version_id: string | null;
};

function toPublication(row: PublicationRow): PublicRoutinePublication {
  return {
    id: row.id,
    routineId: row.routine_id,
    trainerId: row.trainer_id,
    publicToken: row.public_token,
    activeVersionId: row.active_version_id,
  };
}

async function assertRoutineOwnership(client: AdminClient, routineId: string, trainerId: string): Promise<void> {
  const { data, error } = await client
    .from("routines")
    .select("id")
    .eq("id", routineId)
    .eq("trainer_id", trainerId)
    .maybeSingle();

  if (error) throw new Error(`No se pudo validar la propiedad de la rutina: ${error.message}`);
  if (!data) throw new Error("La rutina no pertenece al entrenador autenticado.");
}

export async function loadActivePublicRoutineSnapshot(publicToken: string): Promise<{
  publication: PublicRoutinePublication;
  version: ActivePublicRoutineVersion;
} | null> {
  const client = createAdminClient();
  const { data: publicationRow, error: publicationError } = await client
    .from("public_routine_publications")
    .select("id, routine_id, trainer_id, public_token, active_version_id")
    .eq("public_token", publicToken)
    .maybeSingle();

  if (publicationError) throw new Error(`No se pudo cargar la publicación pública: ${publicationError.message}`);
  if (!publicationRow || !publicationRow.active_version_id) return null;

  const { data: versionRow, error: versionError } = await client
    .from("public_routine_versions")
    .select("id, publication_id, version_number, snapshot, storage_path, published_at, status")
    .eq("id", publicationRow.active_version_id)
    .eq("publication_id", publicationRow.id)
    .eq("status", "active")
    .maybeSingle();

  if (versionError) throw new Error(`No se pudo cargar la versión pública: ${versionError.message}`);
  if (!versionRow) return null;

  return {
    publication: toPublication(publicationRow),
    version: {
      id: versionRow.id,
      publicationId: versionRow.publication_id,
      versionNumber: versionRow.version_number,
      snapshot: versionRow.snapshot as PublicRoutineSnapshot,
      storagePath: versionRow.storage_path,
      publishedAt: versionRow.published_at,
    },
  };
}

/** Reads the immutable PDF bytes for the publication version currently active for a token. */
export async function downloadActivePublicRoutinePdf(publicToken: string): Promise<Buffer | null> {
  const active = await loadActivePublicRoutineSnapshot(publicToken);
  if (!active) return null;

  const client = createAdminClient();
  const { data, error } = await client.storage
    .from(PUBLIC_ROUTINE_PDF_BUCKET)
    .download(active.version.storagePath);

  if (error) throw new Error(`No se pudo descargar el PDF público: ${error.message}`);
  if (!data) return null;
  return Buffer.from(await data.arrayBuffer());
}

export async function storePublicRoutinePdfVersion(input: {
  routineId: string;
  trainerId: string;
  snapshot: PublicRoutineSnapshot;
  pdfBytes: Buffer;
}): Promise<ActivePublicRoutineVersion> {
  const client = createAdminClient();
  await assertRoutineOwnership(client, input.routineId, input.trainerId);

  const { data: publication, error: publicationError } = await client
    .from("public_routine_publications")
    .select("id, routine_id, trainer_id, public_token, active_version_id")
    .eq("routine_id", input.routineId)
    .eq("trainer_id", input.trainerId)
    .maybeSingle();

  if (publicationError) throw new Error(`No se pudo cargar la identidad pública: ${publicationError.message}`);
  if (!publication) throw new Error("La rutina todavía no tiene una publicación pública.");

  const { data: lastVersion, error: lastVersionError } = await client
    .from("public_routine_versions")
    .select("version_number")
    .eq("publication_id", publication.id)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (lastVersionError) throw new Error(`No se pudo calcular la versión pública: ${lastVersionError.message}`);

  const versionNumber = (lastVersion?.version_number ?? 0) + 1;
  const storagePath = `${input.trainerId}/${publication.id}/v${versionNumber}.pdf`;
  const { error: uploadError } = await client.storage
    .from(PUBLIC_ROUTINE_PDF_BUCKET)
    .upload(storagePath, input.pdfBytes, { contentType: "application/pdf", upsert: false });

  // The previous active version is untouched when storage fails.
  if (uploadError) throw new Error(`No se pudo almacenar el PDF público: ${uploadError.message}`);

  const { data: version, error: versionError } = await client
    .from("public_routine_versions")
    .insert({
      publication_id: publication.id,
      version_number: versionNumber,
      snapshot: input.snapshot,
      storage_path: storagePath,
      status: "superseded",
    })
    .select("id, publication_id, version_number, snapshot, storage_path, published_at")
    .single();

  if (versionError || !version) {
    await client.storage.from(PUBLIC_ROUTINE_PDF_BUCKET).remove([storagePath]);
    throw new Error(`No se pudo registrar la versión pública: ${versionError?.message ?? "respuesta vacía"}`);
  }

  const { error: activationError } = await client.rpc("activate_public_routine_version", {
    p_publication_id: publication.id,
    p_version_id: version.id,
    p_trainer_id: input.trainerId,
  });

  if (activationError) {
    await client.storage.from(PUBLIC_ROUTINE_PDF_BUCKET).remove([storagePath]);
    await client.from("public_routine_versions").delete().eq("id", version.id);
    throw new Error(`No se pudo activar la nueva versión pública: ${activationError.message}`);
  }

  return {
    id: version.id,
    publicationId: version.publication_id,
    versionNumber: version.version_number,
    snapshot: version.snapshot as PublicRoutineSnapshot,
    storagePath: version.storage_path,
    publishedAt: version.published_at,
  };
}

export async function createPublicRoutinePublication(input: {
  routineId: string;
  trainerId: string;
}): Promise<PublicRoutinePublication> {
  const client = createAdminClient();
  await assertRoutineOwnership(client, input.routineId, input.trainerId);

  const { data, error } = await client
    .from("public_routine_publications")
    .insert({ routine_id: input.routineId, trainer_id: input.trainerId })
    .select("id, routine_id, trainer_id, public_token, active_version_id")
    .single();

  if (error || !data) throw new Error(`No se pudo crear la publicación pública: ${error?.message ?? "respuesta vacía"}`);
  return toPublication(data);
}

export async function loadTrainerPublicRoutinePublication(
  routineId: string,
  trainerId: string,
): Promise<PublicRoutinePublication | null> {
  const client = createAdminClient();
  const { data, error } = await client
    .from("public_routine_publications")
    .select("id, routine_id, trainer_id, public_token, active_version_id")
    .eq("routine_id", routineId)
    .eq("trainer_id", trainerId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo cargar la publicación pública: ${error.message}`);
  if (!data) return null;

  let activePdfTheme: PublicRoutinePdfTheme | null = null;
  if (data.active_version_id) {
    const { data: activeVersion, error: versionError } = await client
      .from("public_routine_versions")
      .select("snapshot")
      .eq("id", data.active_version_id)
      .eq("publication_id", data.id)
      .eq("status", "active")
      .maybeSingle();
    if (versionError) throw new Error(`No se pudo cargar el tema de la versión pública: ${versionError.message}`);
    const snapshot = activeVersion?.snapshot as PublicRoutineSnapshot | undefined;
    activePdfTheme = snapshot?.pdfTheme ?? null;
  }

  return { ...toPublication(data), activePdfTheme };
}

export async function buildPublicRoutineSnapshot(
  routineId: string,
  trainerId: string,
  pdfTheme?: PublicRoutinePdfTheme,
): Promise<PublicRoutineSnapshot> {
  const client = createAdminClient();
  await assertRoutineOwnership(client, routineId, trainerId);

  const [{ data: routine, error: routineError }, { data: profile, error: profileError }] = await Promise.all([
    client.from("routines").select("id, name, goal, estimated_minutes, start_date, end_date, days, start_weekday, public_logo_url").eq("id", routineId).single(),
    client.from("profiles").select("full_name, logo_url, brand_primary, brand_secondary, pdf_theme_primary, pdf_theme_secondary, pdf_theme_accent").eq("id", trainerId).single(),
  ]);
  if (routineError || !routine) throw new Error(`No se pudo cargar la rutina: ${routineError?.message ?? "no encontrada"}`);
  if (profileError || !profile) throw new Error(`No se pudo cargar la marca del entrenador: ${profileError?.message ?? "no encontrada"}`);

  const { data: exercises, error: exercisesError } = await client
    .from("routine_exercises")
    .select("id, exercise_id, custom_name, description, order_index, sets, reps, time, rest, intensity_pct, day_number, exercises(name)")
    .eq("routine_id", routineId)
    .order("day_number", { ascending: true })
    .order("order_index", { ascending: true });
  if (exercisesError) throw new Error(`No se pudieron cargar los ejercicios: ${exercisesError.message}`);

  const ids = (exercises ?? []).map((exercise) => exercise.id);
  const { data: sets, error: setsError } = ids.length
    ? await client.from("routine_exercise_sets").select("routine_exercise_id, set_number, reps, weight_kg, unit, duration_seconds").in("routine_exercise_id", ids).order("set_number", { ascending: true })
    : { data: [], error: null };
  if (setsError) throw new Error(`No se pudieron cargar las series: ${setsError.message}`);

  return {
    schemaVersion: PUBLIC_ROUTINE_SNAPSHOT_VERSION,
    trainer: {
      name: profile.full_name,
      // The routine may carry its own logo for shared PDFs; the profile one is
      // only the fallback, so publishing one routine never rewrites the others.
      logoUrl: routine.public_logo_url ?? profile.logo_url,
      primaryColor: profile.brand_primary,
      secondaryColor: profile.brand_secondary,
    },
    pdfTheme: pdfTheme ?? {
      primaryColor: profile.pdf_theme_primary ?? DEFAULT_PUBLIC_ROUTINE_PDF_THEME.primaryColor,
      secondaryColor: profile.pdf_theme_secondary ?? DEFAULT_PUBLIC_ROUTINE_PDF_THEME.secondaryColor,
      accentColor: profile.pdf_theme_accent ?? DEFAULT_PUBLIC_ROUTINE_PDF_THEME.accentColor,
    },
    routine: {
      sourceRoutineId: routine.id,
      name: routine.name,
      goal: routine.goal,
      estimatedMinutes: routine.estimated_minutes,
      startDate: routine.start_date,
      endDate: routine.end_date,
      days: routine.days,
      startWeekday: routine.start_weekday,
    },
    exercises: (exercises ?? []).map((exercise) => ({
      dayNumber: exercise.day_number,
      orderIndex: exercise.order_index,
      name: exercise.custom_name ?? (exercise.exercises as unknown as { name: string } | null)?.name ?? "Ejercicio",
      description: exercise.description,
      sets: exercise.exercise_id === null ? 0 : exercise.sets,
      reps: exercise.reps,
      time: exercise.time,
      restSeconds: exercise.exercise_id === null ? 0 : exercise.rest,
      intensityPercent: exercise.exercise_id === null ? null : exercise.intensity_pct,
      setsDetail: exercise.exercise_id === null ? [] : (sets ?? []).filter((set) => set.routine_exercise_id === exercise.id).map((set) => ({
        setNumber: set.set_number,
        reps: set.reps,
        weightKg: set.weight_kg,
        unit: set.unit === "time" ? "time" as const : "reps" as const,
        durationSeconds: set.duration_seconds,
      })),
    })),
  };
}

export async function createOrReplacePublicRoutinePdf(input: {
  routineId: string;
  trainerId: string;
  pdfTheme?: PublicRoutinePdfTheme;
}): Promise<PublicRoutinePublication> {
  const snapshot = await buildPublicRoutineSnapshot(input.routineId, input.trainerId, input.pdfTheme);
  const logo = await loadTrainerLogoBytes(snapshot.trainer.logoUrl);
  const pdfBytes = await generatePublicRoutinePdf(snapshot, { logo });
  let publication = await loadTrainerPublicRoutinePublication(input.routineId, input.trainerId);
  let createdPublication = false;

  if (!publication) {
    publication = await createPublicRoutinePublication(input);
    createdPublication = true;
  }

  try {
    await storePublicRoutinePdfVersion({ ...input, snapshot, pdfBytes });
    return (await loadTrainerPublicRoutinePublication(input.routineId, input.trainerId)) ?? publication;
  } catch (error) {
    if (createdPublication) {
      const client = createAdminClient();
      await client
        .from("public_routine_publications")
        .delete()
        .eq("id", publication.id)
        .eq("trainer_id", input.trainerId)
        .is("active_version_id", null);
    }
    throw error;
  }
}

export async function revokePublicRoutinePublication(routineId: string, trainerId: string): Promise<void> {
  const client = createAdminClient();
  const publication = await loadTrainerPublicRoutinePublication(routineId, trainerId);
  if (!publication) return;
  const { error } = await client.rpc("revoke_public_routine_version", {
    p_publication_id: publication.id,
    p_trainer_id: trainerId,
  });
  if (error) throw new Error(`No se pudo revocar la publicación: ${error.message}`);
}

/** Sets or clears the logo used only by this routine's public PDF. */
export async function setRoutinePublicLogo(input: {
  routineId: string;
  trainerId: string;
  logoUrl: string | null;
}): Promise<void> {
  if (input.logoUrl !== null && !isAllowedLogoUrl(input.logoUrl)) {
    throw new Error("El logo tiene que estar alojado en el almacenamiento de la aplicación.");
  }

  const client = createAdminClient();
  const { data, error } = await client
    .from("routines")
    .update({ public_logo_url: input.logoUrl })
    .eq("id", input.routineId)
    .eq("trainer_id", input.trainerId)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(`No se pudo guardar el logo de la rutina: ${error.message}`);
  if (!data) throw new Error("La rutina no pertenece al entrenador autenticado.");
}
