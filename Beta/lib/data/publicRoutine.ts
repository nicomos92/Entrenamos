/**
 * Versioned, JSON-safe projection used to freeze a routine before PDF creation.
 * Keep this contract limited to content that is safe to share publicly.
 */

export const PUBLIC_ROUTINE_PDF_BUCKET = "public-routine-pdfs" as const;
export const PUBLIC_ROUTINE_SNAPSHOT_VERSION = 1 as const;

export interface PublicRoutineSnapshot {
  schemaVersion: typeof PUBLIC_ROUTINE_SNAPSHOT_VERSION;
  trainer: PublicRoutineTrainerBranding;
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
}

export interface ActivePublicRoutineVersion {
  id: string;
  publicationId: string;
  versionNumber: number;
  snapshot: PublicRoutineSnapshot;
  storagePath: string;
  publishedAt: string;
}
