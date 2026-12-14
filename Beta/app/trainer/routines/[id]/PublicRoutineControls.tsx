"use client";

import { useState, useTransition } from "react";
import { Check, Copy, ExternalLink, ImagePlus, Link2, RefreshCw, ShieldOff } from "lucide-react";
import {
  publishPublicRoutine,
  regeneratePublicRoutinePdf,
  revokePublicRoutine,
} from "@/app/trainer/routines/actions";
import { PublicRoutineLogo } from "@/app/trainer/routines/[id]/PublicRoutineLogo";
import { publicRoutinePdfThemeError, type PublicRoutinePdfTheme } from "@/lib/data/publicRoutine";

export function PublicRoutineControls({
  routineId,
  initialToken,
  trainerId,
  routineLogoUrl,
  profileLogoUrl,
  initialPdfTheme,
}: {
  routineId: string;
  initialToken: string | null;
  trainerId: string;
  routineLogoUrl: string | null;
  profileLogoUrl: string | null;
  initialPdfTheme: PublicRoutinePdfTheme;
}) {
  const [token, setToken] = useState(initialToken);
  const [message, setMessage] = useState<string | null>(null);
  const [pdfTheme, setPdfTheme] = useState(initialPdfTheme);
  const [saveThemeAsDefault, setSaveThemeAsDefault] = useState(false);
  const [isPending, startTransition] = useTransition();
  const themeError = publicRoutinePdfThemeError(pdfTheme);
  const publicUrl = token && typeof window !== "undefined"
    ? `${window.location.origin}/shared/routines/${token}`
    : null;

  function run(action: () => Promise<{ success?: boolean; error?: string; publicToken?: string; warning?: string }>, successMessage: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        setMessage(result.error);
        return;
      }
      if (result.publicToken) setToken(result.publicToken);
      setMessage(result.warning ?? successMessage);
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
      <details className="mt-3 rounded-xl bg-white/50 p-3">
        <summary className="cursor-pointer text-xs font-bold text-primary">Diseño y colores del PDF</summary>
        <div className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <ThemeColorInput
              label="Principal"
              onChange={(primaryColor) => setPdfTheme((current) => ({ ...current, primaryColor }))}
              value={pdfTheme.primaryColor}
            />
            <ThemeColorInput
              label="Secundario"
              onChange={(secondaryColor) => setPdfTheme((current) => ({ ...current, secondaryColor }))}
              value={pdfTheme.secondaryColor}
            />
            <ThemeColorInput
              label="Acento"
              onChange={(accentColor) => setPdfTheme((current) => ({ ...current, accentColor }))}
              value={pdfTheme.accentColor}
            />
          </div>
          <PdfThemePreview theme={pdfTheme} />
          <p className="text-xs text-text-muted">El fondo de la hoja siempre es blanco. Estos colores son independientes de la marca del perfil.</p>
          {themeError && <p className="text-xs font-semibold text-red-700" role="alert">{themeError}</p>}
          <label className="flex items-start gap-2 text-xs text-text-muted">
            <input
              checked={saveThemeAsDefault}
              className="mt-0.5 size-4 accent-current"
              onChange={(event) => setSaveThemeAsDefault(event.target.checked)}
              type="checkbox"
            />
            <span>Guardar esta paleta como predeterminada para mis próximos PDFs</span>
          </label>
        </div>
      </details>
      <div className="mt-3 flex flex-wrap gap-2">
        {!token ? (
          <button className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={isPending || Boolean(themeError)} onClick={() => run(() => publishPublicRoutine(routineId, pdfTheme, saveThemeAsDefault), "PDF publicado.")} type="button"><Link2 size={14} /> Publicar PDF</button>
        ) : (
          <>
            <button className="inline-flex items-center gap-1.5 rounded-xl bg-white/70 px-3 py-2 text-xs font-bold text-primary disabled:opacity-50" disabled={isPending || Boolean(themeError)} onClick={() => run(() => regeneratePublicRoutinePdf(routineId, pdfTheme, saveThemeAsDefault), "PDF actualizado y publicado.")} type="button"><RefreshCw size={14} /> Regenerar PDF</button>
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
          <PublicRoutineLogo
            profileLogoUrl={profileLogoUrl}
            routineId={routineId}
            routineLogoUrl={routineLogoUrl}
            trainerId={trainerId}
          />
        </div>
      </details>
    </div>
  );
}

function ThemeColorInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `pdf-theme-${label.toLowerCase()}`;
  return (
    <label className="flex items-center justify-between gap-2 rounded-lg border border-black/10 bg-white px-3 py-2 text-xs font-semibold text-text-primary" htmlFor={id}>
      <span>{label} <span className="font-mono text-text-muted">{value.toUpperCase()}</span></span>
      <input
        aria-label={`Color ${label.toLowerCase()} del PDF`}
        className="size-8 cursor-pointer rounded border-0 bg-transparent p-0"
        id={id}
        onChange={(event) => onChange(event.target.value.toUpperCase())}
        type="color"
        value={value}
      />
    </label>
  );
}

function PdfThemePreview({ theme }: { theme: PublicRoutinePdfTheme }) {
  const secondaryBackground = getPreviewSurfaceColor(theme.secondaryColor);
  return (
    <div aria-label="Vista previa de los colores del PDF" className="rounded-xl border border-black/10 bg-white p-3" role="img">
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="h-1.5" style={{ backgroundColor: theme.primaryColor }} />
        <div className="px-3 py-2">
          <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: theme.primaryColor }}>Plan de entrenamiento</p>
          <p className="mt-1 text-xs font-bold text-slate-800">Rutina de mantenimiento</p>
          <div className="mt-2 flex items-center gap-2 rounded px-2 py-1.5" style={{ backgroundColor: secondaryBackground }}>
            <span className="h-4 w-1 rounded" style={{ backgroundColor: theme.accentColor }} />
            <span className="text-[10px] font-bold text-slate-800">DÍA 01 · Ejercicio y series</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function getPreviewSurfaceColor(color: string): string {
  const channels = color.slice(1).match(/[\da-f]{2}/gi)?.map((value) => Number.parseInt(value, 16)) ?? [];
  if (channels.length !== 3) return "#E9E2D5";
  const brightness = channels.reduce((sum, channel) => sum + channel / 255, 0) / 3;
  if (brightness >= 0.82) return color;
  return `#${channels.map((channel) => Math.round(channel + (255 - channel) * 0.9).toString(16).padStart(2, "0")).join("")}`;
}
