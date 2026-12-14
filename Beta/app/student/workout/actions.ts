"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

interface SetInput {
  weightKg?: number;
  reps?: number;
  durationSeconds?: number;
  rpe?: number;
}

interface ExerciseFeedback {
  routineExerciseId: string;
  difficulty?: number;
  notes?: string;
  sets?: SetInput[];
}

interface FinishSessionInput {
  assignmentId: string;
  routineId: string;
  totalExercises: number;
  completedExercises: { routineExerciseId: string }[];
  effort: number;
  elapsedMinutes: number;
  exerciseFeedback?: ExerciseFeedback[];
}

export async function finishSession(input: FinishSessionInput) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const isComplete = input.totalExercises > 0 && input.completedExercises.length === input.totalExercises;

  const { data: session, error } = await supabase
    .from("sessions")
    .insert({
      student_id: user.id,
      routine_id: input.routineId,
      assignment_id: input.assignmentId,
      effort: input.effort,
      elapsed_minutes: input.elapsedMinutes,
      status: isComplete ? "completada" : "incompleta",
    })
    .select("id")
    .single();

  if (error || !session) {
    redirect("/student");
  }

  if (input.completedExercises.length > 0) {
    const completedIds = input.completedExercises.map((exercise) => exercise.routineExerciseId);
    const { data: routineExercises, error: routineExercisesError } = await supabase
      .from("routine_exercises")
      .select("id, exercise_id, custom_name")
      .eq("routine_id", input.routineId)
      .in("id", completedIds);

    if (routineExercisesError || routineExercises?.length !== completedIds.length) {
      await supabase.from("sessions").delete().eq("id", session.id);
      redirect("/student/workout");
    }

    const feedbackMap: Record<string, ExerciseFeedback> = {};
    for (const fb of input.exerciseFeedback ?? []) {
      feedbackMap[fb.routineExerciseId] = fb;
    }

    const sessionExercises = [];
    for (const exercise of routineExercises ?? []) {
      const fb = feedbackMap[exercise.id];
      sessionExercises.push({
        session_id: session.id,
        exercise_id: exercise.exercise_id,
        routine_exercise_id: exercise.id,
        custom_name: exercise.exercise_id ? null : exercise.custom_name,
        completed: true,
        difficulty: fb?.difficulty ?? null,
        notes: fb?.notes ?? null,
      });
    }

    const { data: inserted, error: exercisesError } = await supabase
      .from("session_exercises")
      .insert(sessionExercises)
      .select("id, routine_exercise_id");

    if (exercisesError) {
      await supabase.from("sessions").delete().eq("id", session.id);
      redirect("/student/workout");
    }

    const setIdByExercise: Record<string, string> = {};
    for (const se of inserted ?? []) {
      if (se.routine_exercise_id) setIdByExercise[se.routine_exercise_id] = se.id;
    }

    const allSets: {
      session_exercise_id: string;
      set_number: number;
      weight_kg: number | null;
      reps: number | null;
      duration_seconds: number | null;
      rpe: number | null;
    }[] = [];

    for (const fb of input.exerciseFeedback ?? []) {
      const seId = setIdByExercise[fb.routineExerciseId];
      if (!seId || !fb.sets || fb.sets.length === 0) continue;
      for (let i = 0; i < fb.sets.length; i++) {
        allSets.push({
          session_exercise_id: seId,
          set_number: i + 1,
          weight_kg: fb.sets[i].weightKg ?? null,
          reps: fb.sets[i].reps ?? null,
          duration_seconds: fb.sets[i].durationSeconds ?? null,
          rpe: fb.sets[i].rpe ?? null,
        });
      }
    }

    if (allSets.length > 0) {
      await supabase.from("exercise_sets").insert(allSets);
    }
  }

  redirect(`/student/summary?session=${session.id}`);
}

export async function updateSessionNote(sessionId: string, note: string) {
  const supabase = await createClient();
  await supabase.from("sessions").update({ coach_note: note }).eq("id", sessionId);
  revalidatePath(`/student/summary`);
}
