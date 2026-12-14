"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, RotateCcw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { setPublicRoutineLogo } from "@/app/trainer/routines/actions";

const MAX_SIZE_BYTES = 3 * 1024 * 1024;
const LOGO_BUCKET = "logos";

/**
 * Logo used only by this routine's public PDF. It is stored on the routine, not
 * on the profile, so each shared routine can carry its own branding.
 */
export function PublicRoutineLogo({
  routineId,
  trainerId,
  routineLogoUrl,
  profileLogoUrl,
}: {
  routineId: string;
  trainerId: string;
  routineLogoUrl: string | null;
  profileLogoUrl: string | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [customUrl, setCustomUrl] = useState<string | null>(routineLogoUrl);
  const [status, setStatus] = useState<"idle" | "uploading" | "saving">("idle");
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const preview = customUrl ?? profileLogoUrl;

  function save(logoUrl: string | null) {
    setStatus("saving");
    setError(null);
    startTransition(async () => {
      const result = await setPublicRoutineLogo(routineId, logoUrl);
      if (result.error) {
        setError(result.error);
        setStatus("idle");
        return;
      }
      setCustomUrl(logoUrl);
      setStatus("idle");
      router.refresh();
    });
  }

  async function handleFile(file: File) {
    setError(null);

    if (!file.type.startsWith("image/")) {
      setError("El archivo tiene que ser una imagen (PNG, JPG, etc).");
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setError("La imagen no puede pesar más de 3MB.");
      return;
    }

    setStatus("uploading");
    const supabase = createClient();
    const extension = file.name.split(".").pop() || "png";
    const path = `${trainerId}/routine-${routineId}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from(LOGO_BUCKET)
      .upload(path, file, { upsert: true, cacheControl: "3600" });

    if (uploadError) {
      setStatus("idle");
      setError("No se pudo subir la imagen. Intentá de nuevo.");
      return;
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from(LOGO_BUCKET).getPublicUrl(path);

    save(`${publicUrl}?v=${Date.now()}`);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <div className="grid size-20 place-items-center overflow-hidden rounded-2xl bg-soft">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt="Logo de la rutina" className="size-full object-cover" src={preview} />
          ) : (
            <span className="text-xs font-bold text-primary">Sin logo</span>
          )}
        </div>
        <div className="flex-1 space-y-2">
          <button
            className="secondary-button w-full"
            disabled={status !== "idle"}
            onClick={() => inputRef.current?.click()}
            type="button"
          >
            <ImagePlus size={14} /> {status === "uploading" ? "Subiendo..." : status === "saving" ? "Guardando..." : "Subir logo para esta rutina"}
          </button>
          <input
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) handleFile(file);
            }}
            ref={inputRef}
            type="file"
          />
          {customUrl && (
            <button
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-text-muted/10 px-3 py-2 text-xs font-bold text-text-muted disabled:opacity-50"
              disabled={status !== "idle"}
              onClick={() => save(null)}
              type="button"
            >
              <RotateCcw size={14} /> Volver al logo del perfil
            </button>
          )}
        </div>
      </div>

      {error && <p className="text-sm font-bold text-[#DC2626]">{error}</p>}
      <p className="text-xs text-text-muted">
        {customUrl
          ? "Esta rutina usa su propio logo. El resto de tus PDFs sigue con el del perfil."
          : "Estás usando el logo de tu perfil. Podés subir uno distinto solo para esta rutina."}
      </p>
      <p className="text-xs text-text-muted">
        El logo se congela al publicar: después de cambiarlo usá Regenerar PDF.
      </p>
    </div>
  );
}
