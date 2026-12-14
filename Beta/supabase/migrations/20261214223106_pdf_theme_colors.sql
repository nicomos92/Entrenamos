-- Optional PDF-only palette defaults for trainers.
-- NULL keeps the application fallback palette; profile branding remains separate.

alter table public.profiles
  add column if not exists pdf_theme_primary text,
  add column if not exists pdf_theme_secondary text,
  add column if not exists pdf_theme_accent text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_pdf_theme_primary_format'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_pdf_theme_primary_format
      check (pdf_theme_primary is null or pdf_theme_primary ~ '^#[0-9A-Fa-f]{6}$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_pdf_theme_secondary_format'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_pdf_theme_secondary_format
      check (pdf_theme_secondary is null or pdf_theme_secondary ~ '^#[0-9A-Fa-f]{6}$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_pdf_theme_accent_format'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_pdf_theme_accent_format
      check (pdf_theme_accent is null or pdf_theme_accent ~ '^#[0-9A-Fa-f]{6}$');
  end if;
end $$;
