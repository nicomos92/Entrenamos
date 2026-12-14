-- Allow routine-only instructional items that are not part of the reusable exercise catalog.
alter table public.routine_exercises
  alter column exercise_id drop not null,
  add column custom_name text,
  add column description text;

alter table public.routine_exercises
  add constraint routine_exercises_catalog_or_custom_check
  check (
    (exercise_id is not null and custom_name is null and description is null)
    or (
      exercise_id is null
      and nullif(trim(custom_name), '') is not null
      and nullif(trim(description), '') is not null
      and sets = 0
      and reps is null
      and time is null
      and rest = 0
      and intensity_pct is null
    )
  );

-- Keep a completion record for routine-only items without inventing a catalog exercise.
alter table public.session_exercises
  alter column exercise_id drop not null,
  add column routine_exercise_id uuid references public.routine_exercises (id) on delete set null,
  add column custom_name text;

alter table public.session_exercises
  add constraint session_exercises_source_check
  check (exercise_id is not null or nullif(trim(custom_name), '') is not null);

create index if not exists idx_session_exercises_routine_exercise
  on public.session_exercises (routine_exercise_id);
