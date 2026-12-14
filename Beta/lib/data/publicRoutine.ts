/**
 * Versioned, JSON-safe projection used to freeze a routine before PDF creation.
 * Keep this contract limited to content that is safe to share publicly.
 */

export const PUBLIC_ROUTINE_PDF_BUCKET = "public-routine-pdfs" as const;
export const PUBLIC_ROUTINE_SNAPSHOT_VERSION = 2 as const;

export const DEFAULT_PUBLIC_ROUTINE_PDF_THEME = {
  primaryColor: "#17243A",
  secondaryColor: "#E9E2D5",
  accentColor: "#B8794A",
} as const;

export interface PublicRoutinePdfTheme {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

export function publicRoutinePdfThemeError(theme: PublicRoutinePdfTheme): string | null {
  if (!theme || typeof theme !== "object") {
    return "Elegí colores válidos para el diseño del PDF.";
  }
  const colors = [theme.primaryColor, theme.secondaryColor, theme.accentColor];
  if (colors.some((color) => !/^#[\da-f]{6}$/i.test(color))) {
    return "Elegí colores válidos para el diseño del PDF.";
  }
  if (contrastRatio(theme.primaryColor, "#FFFFFF") < 4.5) {
    return "El color principal debe tener suficiente contraste con el fondo blanco.";
  }
  if (contrastRatio(theme.accentColor, "#FFFFFF") < 3) {
    return "El color de acento necesita más contraste para verse bien sobre blanco.";
  }
  return null;
}

function contrastRatio(first: string, second: string): number {
  const luminance = (color: string) => {
    const channels = color.slice(1).match(/[\da-f]{2}/gi)?.map((value) => Number.parseInt(value, 16) / 255) ?? [];
    const [red, green, blue] = channels.map((channel) => (
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    ));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

export interface PublicRoutineSnapshot {
  schemaVersion: 1 | typeof PUBLIC_ROUTINE_SNAPSHOT_VERSION;
  trainer: PublicRoutineTrainerBranding;
  /** Chosen independently from trainer branding and frozen with this PDF version. */
  pdfTheme?: PublicRoutinePdfTheme;
  routine: {
    sourceRoutineId: string;
    name: string;
    goal: string;
    estimatedMinutes: number;
    startDate: string | null;
    endDate: string | null;
    days: number;
    startWeekday: number;
  };
  exercises: PublicRoutineExercise[];
}

export interface PublicRoutineTrainerBranding {
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface PublicRoutineExercise {
  dayNumber: number;
  orderIndex: number;
  name: string;
  description?: string | null;
  sets: number;
  reps: number | null;
  time: string | null;
  restSeconds: number;
  intensityPercent: number | null;
  setsDetail: PublicRoutineSet[];
}

export interface PublicRoutineSet {
  setNumber: number;
  reps: number | null;
  weightKg: number | null;
  unit: "reps" | "time";
  durationSeconds: number | null;
}

export interface PublicRoutinePublication {
  id: string;
  routineId: string;
  trainerId: string;
  publicToken: string;
  activeVersionId: string | null;
  /** Theme captured in the active version, when loaded for trainer controls. */
  activePdfTheme?: PublicRoutinePdfTheme | null;
}

export interface ActivePublicRoutineVersion {
  id: string;
  publicationId: string;
  versionNumber: number;
  snapshot: PublicRoutineSnapshot;
  storagePath: string;
  publishedAt: string;
}
