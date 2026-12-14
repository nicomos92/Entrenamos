-- Per-routine logo for the public PDF.
-- Null means "use the trainer profile logo", so existing publications keep
-- their current branding without any data migration.

alter table public.routines
  add column if not exists public_logo_url text;
