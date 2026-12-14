"use client";

import { useState, useTransition } from "react";
import { Check, Copy, ExternalLink, ImagePlus, Link2, RefreshCw, ShieldOff } from "lucide-react";
import {
  publishPublicRoutine,
  regeneratePublicRoutinePdf,
  revokePublicRoutine,
} from "@/app/trainer/routines/actions";
import { LogoUploader } from "@/app/components/trainer/LogoUploader";

export function PublicRoutineControls({
  routineId,
  initialToken,
  trainerId,
  trainerLogoUrl,
}: {
  routineId: string;
  initialToken: string | null;
  trainerId: string;
  trainerLogoUrl: string | null;
}) {
  const [token, setToken] = useState(initialToken);
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const publicUrl = token && typeof window !== "undefined"
    ? `${window.location.origin}/shared/routines/${token}`
    : null;

  function run(action: () => Promise<{ success?: boolean; error?: string; publicToken?: string }>, successMessage: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        setMessage(result.error);
        return;
      }
      if (result.publicToken) setToken(result.publicToken);
      setMessage(successMessage);
    });
  }

  async function copyUrl() {
    if (!publicUrl) return;
    await navigator.clipboard.writeText(publicUrl);
    setMessage("Enlace copiado.");
  }

  return (
    <div className="rounded-2xl bg-soft/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-bold text-primary"><Link2 size={16} /> PDF público</p>
          <p className="mt-1 text-sm text-text-muted">
            {token ? "Hay una versión publicada y congelada." : "Publicá una copia PDF congelada para compartir."}
          </p>
        </div>
        {token && <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">Publicado</span>}
      </div>
      {publicUrl && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input className="min-w-0 flex-1 rounded-xl border border-black/10 bg-white/60 px-3 py-2 text-xs text-text-muted" readOnly value={publicUrl} />
          <button className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={isPending} onClick={copyUrl} type="button"><Copy size={14} /> Copiar</button>
          <a className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/70 px-3 py-2 text-xs font-bold text-primary" href={publicUrl} rel="noreferrer" target="_blank"><ExternalLink size={14} /> Ver PDF</a>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {!token ? (
          <button className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={isPending} onClick={() => run(() => publishPublicRoutine(routineId), "PDF publicado.")} type="button"><Link2 size={14} /> Publicar PDF</button>
        ) : (
          <>
            <button className="inline-flex items-center gap-1.5 rounded-xl bg-white/70 px-3 py-2 text-xs font-bold text-primary disabled:opacity-50" disabled={isPending} onClick={() => run(() => regeneratePublicRoutinePdf(routineId), "PDF actualizado y publicado.")} type="button"><RefreshCw size={14} /> Regenerar PDF</button>
            <button className="inline-flex items-center gap-1.5 rounded-xl bg-text-muted/10 px-3 py-2 text-xs font-bold text-text-muted disabled:opacity-50" disabled={isPending} onClick={() => run(async () => { const result = await revokePublicRoutine(routineId); if (result.success) setToken(null); return result; }, "PDF revocado.")} type="button"><ShieldOff size={14} /> Revocar</button>
          </>
        )}
      </div>
      {message && <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-text-muted"><Check size={13} /> {message}</p>}
      <details className="mt-3 rounded-xl bg-white/50 p-3">
        <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-primary">
          <ImagePlus size={14} /> Logo del PDF
        </summary>
        <div className="mt-3">
          <LogoUploader
            description="Se imprime en el encabezado del PDF público. El logo queda congelado con la publicación, así que después de cambiarlo usá Regenerar PDF."
            initialLogoUrl={trainerLogoUrl}
            userId={trainerId}
          />
        </div>
      </details>
    </div>
  );
}
