import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase, type FakeSupabase } from "../../test/helpers/fakeSupabase";
import { pngResponse } from "../../test/helpers/pngFixture";

const { state } = vi.hoisted(() => ({ state: { client: null as unknown } }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => state.client,
}));

import { DEFAULT_PUBLIC_ROUTINE_PDF_THEME, PUBLIC_ROUTINE_PDF_BUCKET } from "@/lib/data/publicRoutine";
import {
  buildPublicRoutineSnapshot,
  createOrReplacePublicRoutinePdf,
  downloadActivePublicRoutinePdf,
  loadActivePublicRoutineSnapshot,
  loadTrainerPublicRoutinePublication,
  revokePublicRoutinePublication,
  setRoutinePublicLogo,
  storePublicRoutinePdfVersion,
} from "@/lib/data/publicRoutineStorage";

const TRAINER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_TRAINER_ID = "22222222-2222-4222-8222-222222222222";
const ROUTINE_ID = "33333333-3333-4333-8333-333333333333";
const EXERCISE_ROW_ID = "44444444-4444-4444-8444-444444444444";
const PUBLIC_TOKEN = "a".repeat(48);

function fakePdfBytes(label: string): Buffer {
  return Buffer.from(`%PDF-1.7\n${label}\n%%EOF`, "latin1");
}

function seedWorld(): FakeSupabase {
  return createFakeSupabase({
    routines: [
      {
        id: ROUTINE_ID,
        trainer_id: TRAINER_ID,
        name: "Fuerza base",
        goal: "Hipertrofia",
        estimated_minutes: 45,
        start_date: "2026-12-01",
        end_date: null,
        days: 2,
        start_weekday: 1,
      },
      {
        id: "33333333-3333-4333-8333-3333333333ff",
        trainer_id: OTHER_TRAINER_ID,
        name: "Rutina ajena",
        goal: "Movilidad",
        estimated_minutes: 30,
        start_date: null,
        end_date: null,
        days: 1,
        start_weekday: 3,
      },
    ],
    profiles: [
      {
        id: TRAINER_ID,
        full_name: "Coach Ana",
        logo_url: null,
        brand_primary: "#123456",
        brand_secondary: "#f1f5f9",
      },
      {
        id: OTHER_TRAINER_ID,
        full_name: "Coach Bruno",
        logo_url: null,
        brand_primary: null,
        brand_secondary: null,
      },
    ],
    routineExercises: [
      {
        id: EXERCISE_ROW_ID,
        routine_id: ROUTINE_ID,
        exercise_id: "exercise-1",
        order_index: 0,
        sets: 3,
        reps: 10,
        time: null,
        rest: 60,
        intensity_pct: 70,
        day_number: 1,
        exercises: { name: "Sentadilla" },
      },
    ],
    routineExerciseSets: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        routine_exercise_id: EXERCISE_ROW_ID,
        set_number: 1,
        reps: 10,
        weight_kg: 40,
        unit: "reps",
        duration_seconds: null,
      },
      {
        id: "55555555-5555-4555-8555-555555555556",
        routine_exercise_id: EXERCISE_ROW_ID,
        set_number: 2,
        reps: null,
        weight_kg: null,
        unit: "time",
        duration_seconds: 45,
      },
    ],
  });
}

function useFake(fake: FakeSupabase): FakeSupabase {
  state.client = fake.client;
  return fake;
}

describe("public routine PDF contract", () => {
  beforeEach(() => {
    state.client = null;
  });

  it("publishes one immutable active version for the owning trainer", async () => {
    const fake = useFake(seedWorld());

    const publication = await createOrReplacePublicRoutinePdf({
      routineId: ROUTINE_ID,
      trainerId: TRAINER_ID,
    });

    expect(publication.publicToken).toMatch(/^[a-f0-9]{48}$/);
    expect(publication.activeVersionId).not.toBeNull();
    expect(fake.publications).toHaveLength(1);
    expect(fake.versions).toHaveLength(1);

    const active = await loadActivePublicRoutineSnapshot(publication.publicToken);
    expect(active?.version.versionNumber).toBe(1);
    expect(active?.version.snapshot.routine.name).toBe("Fuerza base");
    expect(active?.version.snapshot.exercises[0].name).toBe("Sentadilla");
    expect(active?.version.snapshot.exercises[0].setsDetail).toHaveLength(2);

    const storagePath = `${TRAINER_ID}/${publication.id}/v1.pdf`;
    expect(fake.files.has(storagePath)).toBe(true);
    const served = await downloadActivePublicRoutinePdf(publication.publicToken);
    expect(served?.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("loads the active PDF theme instead of the trainer's newer defaults", async () => {
    const fake = useFake(seedWorld());
    const frozenTheme = {
      primaryColor: "#102030",
      secondaryColor: "#DDEEFF",
      accentColor: "#A04020",
    };
    const publication = await createOrReplacePublicRoutinePdf({
      routineId: ROUTINE_ID,
      trainerId: TRAINER_ID,
      pdfTheme: frozenTheme,
    });
    fake.tables.profiles[0].pdf_theme_primary = "#334455";

    const loaded = await loadTrainerPublicRoutinePublication(ROUTINE_ID, TRAINER_ID);

    expect(loaded?.activeVersionId).toBe(publication.activeVersionId);
    expect(loaded?.activePdfTheme).toEqual(frozenTheme);
  });

  it("projects routine-only text exercises without set prescriptions", async () => {
    const fake = seedWorld();
    fake.tables.routine_exercises.push({
      id: "44444444-4444-4444-8444-444444444445",
      routine_id: ROUTINE_ID,
      exercise_id: null,
      custom_name: "Respiración diafragmática",
      description: "Acostate y expandí el abdomen al inhalar.",
      order_index: 1,
      sets: 0,
      reps: null,
      time: null,
      rest: 0,
      intensity_pct: null,
      day_number: 1,
      exercises: null,
    });
    useFake(fake);

    const snapshot = await buildPublicRoutineSnapshot(ROUTINE_ID, TRAINER_ID);
    const customExercise = snapshot.exercises.find((exercise) => exercise.name === "Respiración diafragmática");

    expect(customExercise).toMatchObject({
      description: "Acostate y expandí el abdomen al inhalar.",
      sets: 0,
      reps: null,
      time: null,
      restSeconds: 0,
      intensityPercent: null,
      setsDetail: [],
    });
  });

  it("keeps the published snapshot and PDF frozen after the source routine changes", async () => {
    const fake = useFake(seedWorld());
    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });
    const frozen = await loadActivePublicRoutineSnapshot(publication.publicToken);
    const frozenBytes = Buffer.from(fake.files.get(`${TRAINER_ID}/${publication.id}/v1.pdf`) ?? Buffer.alloc(0));

    fake.tables.routines[0].name = "Fuerza base editada";
    fake.tables.routines[0].goal = "Fuerza máxima";
    fake.tables.routine_exercises[0].sets = 5;
    fake.tables.routine_exercises[0].exercises = { name: "Sentadilla búlgara" };
    fake.tables.routine_exercise_sets.splice(1, 1);

    const afterEdit = await loadActivePublicRoutineSnapshot(publication.publicToken);
    expect(afterEdit?.version.snapshot).toEqual(frozen?.version.snapshot);

    const servedAfterEdit = await downloadActivePublicRoutinePdf(publication.publicToken);
    expect(servedAfterEdit?.equals(frozenBytes)).toBe(true);
  });

  it("republishes a changed routine as a new version behind the same stable URL", async () => {
    const fake = useFake(seedWorld());
    const first = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });
    const firstBytes = Buffer.from(fake.files.get(`${TRAINER_ID}/${first.id}/v1.pdf`) ?? Buffer.alloc(0));

    fake.tables.routines[0].name = "Fuerza base v2";
    const second = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(second.publicToken).toBe(first.publicToken);
    expect(second.id).toBe(first.id);
    expect(fake.publications).toHaveLength(1);
    expect(fake.versions).toHaveLength(2);

    const [oldVersion, newVersion] = fake.versions;
    expect(oldVersion.status).toBe("superseded");
    expect(oldVersion.superseded_at).not.toBeNull();
    expect(newVersion.status).toBe("active");
    expect(newVersion.version_number).toBe(2);
    expect(fake.publications[0].active_version_id).toBe(newVersion.id);

    const active = await loadActivePublicRoutineSnapshot(first.publicToken);
    expect(active?.version.versionNumber).toBe(2);
    expect(active?.version.snapshot.routine.name).toBe("Fuerza base v2");

    const newBytes = fake.files.get(`${TRAINER_ID}/${first.id}/v2.pdf`);
    expect(newBytes).toBeDefined();
    expect(newBytes?.equals(firstBytes)).toBe(false);
    // The superseded PDF is retained, but the public URL never serves it again.
    expect(fake.files.has(`${TRAINER_ID}/${first.id}/v1.pdf`)).toBe(true);
  });

  it("returns not found instead of serving a superseded version when no publication is active", async () => {
    const fake = seedWorld();
    fake.publications.push({
      id: "66666666-6666-4666-8666-666666666666",
      routine_id: ROUTINE_ID,
      trainer_id: TRAINER_ID,
      public_token: PUBLIC_TOKEN,
      active_version_id: null,
    });
    fake.versions.push({
      id: "77777777-7777-4777-8777-777777777777",
      publication_id: "66666666-6666-4666-8666-666666666666",
      version_number: 1,
      snapshot: { stale: true },
      storage_path: `${TRAINER_ID}/66666666/v1.pdf`,
      status: "superseded",
    });
    fake.files.set(`${TRAINER_ID}/66666666/v1.pdf`, fakePdfBytes("stale"));
    useFake(fake);

    expect(await loadActivePublicRoutineSnapshot(PUBLIC_TOKEN)).toBeNull();
    expect(await downloadActivePublicRoutinePdf(PUBLIC_TOKEN)).toBeNull();
    expect(fake.storageCalls.filter((call) => call.operation === "download")).toHaveLength(0);
  });

  it("rejects publish, replace and deactivate attempts from a caller who does not own the routine", async () => {
    const fake = useFake(seedWorld());

    await expect(
      createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: OTHER_TRAINER_ID }),
    ).rejects.toThrow(/no pertenece al entrenador/i);
    expect(fake.publications).toHaveLength(0);
    expect(fake.files.size).toBe(0);

    const owned = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });
    const snapshot = await buildPublicRoutineSnapshot(ROUTINE_ID, TRAINER_ID);

    await expect(
      storePublicRoutinePdfVersion({
        routineId: ROUTINE_ID,
        trainerId: OTHER_TRAINER_ID,
        snapshot,
        pdfBytes: fakePdfBytes("intruder"),
      }),
    ).rejects.toThrow(/no pertenece al entrenador/i);
    expect(fake.versions).toHaveLength(1);

    await expect(revokePublicRoutinePublication(ROUTINE_ID, OTHER_TRAINER_ID)).resolves.toBeUndefined();
    const stillActive = await loadActivePublicRoutineSnapshot(owned.publicToken);
    expect(stillActive?.version.versionNumber).toBe(1);
    expect(fake.publications[0].active_version_id).toBe(owned.activeVersionId);
  });

  it("stops serving the stable URL when the owning trainer deactivates the publication", async () => {
    const fake = useFake(seedWorld());
    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    await revokePublicRoutinePublication(ROUTINE_ID, TRAINER_ID);

    expect(fake.versions[0].status).toBe("revoked");
    expect(fake.publications[0].active_version_id).toBeNull();
    expect(await loadActivePublicRoutineSnapshot(publication.publicToken)).toBeNull();
    expect(await downloadActivePublicRoutinePdf(publication.publicToken)).toBeNull();
    // Revocation is a state change, not a storage deletion.
    expect(fake.files.size).toBe(1);
  });

  it("projects only the public snapshot contract and never reads private entities", async () => {
    const fake = useFake(seedWorld());

    const snapshot = await buildPublicRoutineSnapshot(ROUTINE_ID, TRAINER_ID);

    expect(Object.keys(snapshot).sort()).toEqual(["exercises", "pdfTheme", "routine", "schemaVersion", "trainer"]);
    expect(snapshot.schemaVersion).toBe(2);
    expect(snapshot.pdfTheme).toEqual(DEFAULT_PUBLIC_ROUTINE_PDF_THEME);
    expect(Object.keys(snapshot.trainer).sort()).toEqual(["logoUrl", "name", "primaryColor", "secondaryColor"]);
    expect(Object.keys(snapshot.routine).sort()).toEqual([
      "days",
      "endDate",
      "estimatedMinutes",
      "goal",
      "name",
      "sourceRoutineId",
      "startDate",
      "startWeekday",
    ]);
    expect(Object.keys(snapshot.exercises[0]).sort()).toEqual([
      "dayNumber",
      "description",
      "intensityPercent",
      "name",
      "orderIndex",
      "reps",
      "restSeconds",
      "sets",
      "setsDetail",
      "time",
    ]);
    expect(Object.keys(snapshot.exercises[0].setsDetail[0]).sort()).toEqual([
      "durationSeconds",
      "reps",
      "setNumber",
      "unit",
      "weightKg",
    ]);

    const publicReadAllowlist = new Set([
      "routines",
      "profiles",
      "routine_exercises",
      "routine_exercise_sets",
      "public_routine_publications",
      "public_routine_versions",
    ]);
    expect(fake.reads.length).toBeGreaterThan(0);
    for (const read of fake.reads) {
      expect(publicReadAllowlist.has(read.table)).toBe(true);
    }
    const requestedColumns = fake.reads.flatMap((read) => read.columns.toLowerCase());
    for (const privateColumn of ["email", "student", "payment", "message", "body_metric"]) {
      expect(requestedColumns.some((columns) => columns.includes(privateColumn))).toBe(false);
    }
  });

  it("freezes a custom PDF theme without replacing trainer branding colors", async () => {
    const theme = {
      primaryColor: "#17243A",
      secondaryColor: "#E9E2D5",
      accentColor: "#B8794A",
    };
    const fake = useFake(seedWorld());

    const snapshot = await buildPublicRoutineSnapshot(ROUTINE_ID, TRAINER_ID, theme);

    expect(snapshot.pdfTheme).toEqual(theme);
    expect(snapshot.trainer.primaryColor).toBe("#123456");
    expect(snapshot.trainer.secondaryColor).toBe("#f1f5f9");
    expect(fake.tables.profiles[0].brand_primary).toBe("#123456");
  });

  it("uses the trainer's saved PDF palette when a publication does not override it", async () => {
    const fake = useFake(seedWorld());
    fake.tables.profiles[0].pdf_theme_primary = "#1A2B3C";
    fake.tables.profiles[0].pdf_theme_secondary = "#E8E4DA";
    fake.tables.profiles[0].pdf_theme_accent = "#A75E35";

    const snapshot = await buildPublicRoutineSnapshot(ROUTINE_ID, TRAINER_ID);

    expect(snapshot.pdfTheme).toEqual({
      primaryColor: "#1A2B3C",
      secondaryColor: "#E8E4DA",
      accentColor: "#A75E35",
    });
  });

  it("leaves the previous active version untouched when storing a replacement PDF fails", async () => {
    const fake = useFake(seedWorld());
    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    fake.tables.routines[0].name = "Fuerza base v2";
    fake.failUpload = true;

    await expect(
      createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID }),
    ).rejects.toThrow(/no se pudo almacenar/i);

    expect(fake.publications).toHaveLength(1);
    expect(publication.activeVersionId).toBe(fake.publications[0].active_version_id);
    expect(fake.versions).toHaveLength(1);
    expect(fake.versions[0].status).toBe("active");
  });

  it("rolls back a brand new publication when activation fails", async () => {
    const fake = useFake(seedWorld());
    fake.rpcFailures.activate_public_routine_version = "activation exploded";

    await expect(
      createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID }),
    ).rejects.toThrow(/no se pudo activar/i);

    expect(fake.publications).toHaveLength(0);
    expect(fake.versions).toHaveLength(0);
    expect(fake.files.size).toBe(0);
  });

  it("keeps serving the active version when activation of a replacement fails", async () => {
    const fake = useFake(seedWorld());
    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });
    const activeBytes = Buffer.from(fake.files.get(`${TRAINER_ID}/${publication.id}/v1.pdf`) ?? Buffer.alloc(0));

    fake.tables.routines[0].name = "Fuerza base v2";
    fake.rpcFailures.activate_public_routine_version = "activation exploded";

    await expect(
      createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID }),
    ).rejects.toThrow(/no se pudo activar/i);

    expect(fake.versions).toHaveLength(1);
    expect(fake.versions[0].status).toBe("active");
    expect(fake.publications[0].active_version_id).toBe(publication.activeVersionId);
    expect(fake.files.has(`${TRAINER_ID}/${publication.id}/v2.pdf`)).toBe(false);

    const served = await downloadActivePublicRoutinePdf(publication.publicToken);
    expect(served?.equals(activeBytes)).toBe(true);
  });

  it("stores PDFs only in the private public-routine bucket", async () => {
    const fake = useFake(seedWorld());
    await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    const uploads = fake.storageCalls.filter((call) => call.operation === "upload");
    expect(uploads).toHaveLength(1);
    expect(PUBLIC_ROUTINE_PDF_BUCKET).toBe("public-routine-pdfs");
    expect(fake.files.size).toBe(1);
    expect([...fake.files.keys()][0]).toMatch(new RegExp(`^${TRAINER_ID}/`));
  });
});

describe("trainer logo on the public PDF", () => {
  const SUPABASE_URL = "https://project.supabase.co";
  const LOGO_URL = `${SUPABASE_URL}/storage/v1/object/public/logos/${TRAINER_ID}/logo.png?v=1`;

  function seedWithLogo(logoUrl: string): FakeSupabase {
    const fake = seedWorld();
    fake.tables.profiles[0].logo_url = logoUrl;
    return fake;
  }

  function logoFetchMock() {
    return vi.fn(async (url: string) => {
      if (!url.startsWith(SUPABASE_URL) && !url.startsWith("http://127.0.0.1")) {
        throw new Error(`Unexpected logo origin: ${url}`);
      }
      return pngResponse();
    });
  }

  function publishedPdf(fake: FakeSupabase, publicationId: string): Buffer {
    return fake.files.get(`${TRAINER_ID}/${publicationId}/v1.pdf`) ?? Buffer.alloc(0);
  }

  beforeEach(() => {
    state.client = null;
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("embeds the logo resolved from our own Storage host", async () => {
    const fetchMock = logoFetchMock();
    vi.stubGlobal("fetch", fetchMock);
    const fake = useFake(seedWithLogo(LOGO_URL));

    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(LOGO_URL);
    expect(publishedPdf(fake, publication.id).toString("latin1")).toContain("/Subtype /Image");
  });

  it("refuses to fetch a logo from a foreign host", async () => {
    const fetchMock = vi.fn(async () => pngResponse());
    vi.stubGlobal("fetch", fetchMock);
    const fake = useFake(seedWithLogo("http://169.254.169.254/latest/meta-data/iam/security-credentials/"));

    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(publishedPdf(fake, publication.id).toString("latin1")).not.toContain("/Subtype /Image");
  });

  it("refuses a foreign host even when it speaks https", async () => {
    const fetchMock = vi.fn(async () => pngResponse());
    vi.stubGlobal("fetch", fetchMock);
    const fake = useFake(seedWithLogo("https://169.254.169.254/latest/meta-data/iam/security-credentials/"));

    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(publishedPdf(fake, publication.id).toString("latin1")).not.toContain("/Subtype /Image");
  });

  it("refuses a same-host URL outside the public logos bucket", async () => {
    const fetchMock = vi.fn(async () => pngResponse());
    vi.stubGlobal("fetch", fetchMock);
    const fake = useFake(seedWithLogo(`${SUPABASE_URL}/storage/v1/object/public/private/secret.png`));

    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(publishedPdf(fake, publication.id).toString("latin1")).not.toContain("/Subtype /Image");
  });

  it("allows the local Supabase instance over http during development", async () => {
    const localUrl = `http://127.0.0.1:54321/storage/v1/object/public/logos/${TRAINER_ID}/logo.png`;
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    const fetchMock = logoFetchMock();
    vi.stubGlobal("fetch", fetchMock);
    const fake = useFake(seedWithLogo(localUrl));

    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(fetchMock).toHaveBeenCalledWith(localUrl, expect.objectContaining({ cache: "no-store" }));
    expect(publishedPdf(fake, publication.id).toString("latin1")).toContain("/Subtype /Image");
  });

  it("ignores responses that are not a PNG or JPEG image", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>not an image</html>", { status: 200, headers: { "content-type": "text/html" } })),
    );
    const fake = useFake(seedWithLogo(`${LOGO_URL}&next=1`));

    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(publishedPdf(fake, publication.id).toString("latin1")).not.toContain("/Subtype /Image");
  });

  it("ignores a logo larger than the upload limit", async () => {
    const oversized = new Uint8Array(3 * 1024 * 1024 + 1);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(oversized, { status: 200, headers: { "content-type": "image/png" } })),
    );
    const fake = useFake(seedWithLogo(LOGO_URL));

    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(publishedPdf(fake, publication.id).toString("latin1")).not.toContain("/Subtype /Image");
  });

  it("publishes anyway when the logo request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    const fake = useFake(seedWithLogo(LOGO_URL));

    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(publication.publicToken).toMatch(/^[a-f0-9]{48}$/);
    expect(fake.versions[0].status).toBe("active");
    expect(publishedPdf(fake, publication.id).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
});

describe("per-routine logo", () => {
  const SUPABASE_URL = "https://project.supabase.co";
  const PROFILE_LOGO = `${SUPABASE_URL}/storage/v1/object/public/logos/${TRAINER_ID}/logo.png?v=1`;
  const ROUTINE_LOGO = `${SUPABASE_URL}/storage/v1/object/public/logos/${TRAINER_ID}/routine-${ROUTINE_ID}.png?v=2`;

  function seedWithBothLogos(): FakeSupabase {
    const fake = seedWorld();
    fake.tables.profiles[0].logo_url = PROFILE_LOGO;
    return fake;
  }

  function publishedPdf(fake: FakeSupabase, publicationId: string): Buffer {
    return fake.files.get(`${TRAINER_ID}/${publicationId}/v1.pdf`) ?? Buffer.alloc(0);
  }

  beforeEach(() => {
    state.client = null;
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("falls back to the profile logo when the routine has none", async () => {
    const fake = useFake(seedWithBothLogos());

    const snapshot = await buildPublicRoutineSnapshot(ROUTINE_ID, TRAINER_ID);

    expect(fake.tables.routines[0].public_logo_url).toBeUndefined();
    expect(snapshot.trainer.logoUrl).toBe(PROFILE_LOGO);
  });

  it("prefers the routine logo over the profile one", async () => {
    const fake = useFake(seedWithBothLogos());
    fake.tables.routines[0].public_logo_url = ROUTINE_LOGO;

    const snapshot = await buildPublicRoutineSnapshot(ROUTINE_ID, TRAINER_ID);

    expect(snapshot.trainer.logoUrl).toBe(ROUTINE_LOGO);
  });

  it("fetches the routine logo when publishing, leaving the profile logo untouched", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toBe(ROUTINE_LOGO);
      return pngResponse();
    });
    vi.stubGlobal("fetch", fetchMock);
    const fake = useFake(seedWithBothLogos());
    fake.tables.routines[0].public_logo_url = ROUTINE_LOGO;

    const publication = await createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(publishedPdf(fake, publication.id)).toBeDefined();
    expect(fake.tables.profiles[0].logo_url).toBe(PROFILE_LOGO);
  });

  it("stores and clears the routine logo", async () => {
    const fake = useFake(seedWithBothLogos());

    await setRoutinePublicLogo({ routineId: ROUTINE_ID, trainerId: TRAINER_ID, logoUrl: ROUTINE_LOGO });
    expect(fake.tables.routines[0].public_logo_url).toBe(ROUTINE_LOGO);

    await setRoutinePublicLogo({ routineId: ROUTINE_ID, trainerId: TRAINER_ID, logoUrl: null });
    expect(fake.tables.routines[0].public_logo_url).toBeNull();
  });

  it("rejects a logo that is not hosted by the app", async () => {
    const fake = useFake(seedWithBothLogos());

    await expect(
      setRoutinePublicLogo({
        routineId: ROUTINE_ID,
        trainerId: TRAINER_ID,
        logoUrl: "http://169.254.169.254/latest/meta-data/x.png",
      }),
    ).rejects.toThrow(/alojado en el almacenamiento/i);
    await expect(
      setRoutinePublicLogo({
        routineId: ROUTINE_ID,
        trainerId: TRAINER_ID,
        logoUrl: "https://169.254.169.254/latest/meta-data/x.png",
      }),
    ).rejects.toThrow(/alojado en el almacenamiento/i);
    await expect(
      setRoutinePublicLogo({
        routineId: ROUTINE_ID,
        trainerId: TRAINER_ID,
        logoUrl: `${SUPABASE_URL}/storage/v1/object/public/private/x.png`,
      }),
    ).rejects.toThrow(/alojado en el almacenamiento/i);
    expect(fake.tables.routines[0].public_logo_url).toBeUndefined();
  });

  it("rejects a caller who does not own the routine", async () => {
    const fake = useFake(seedWithBothLogos());

    await expect(
      setRoutinePublicLogo({ routineId: ROUTINE_ID, trainerId: OTHER_TRAINER_ID, logoUrl: ROUTINE_LOGO }),
    ).rejects.toThrow(/no pertenece al entrenador/i);
    expect(fake.tables.routines[0].public_logo_url).toBeUndefined();
  });
});
