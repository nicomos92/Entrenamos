-- Public routine PDF sharing foundation.
-- Published content is stored as immutable snapshots and is independent from
-- the editable routine and its assignment status.

create extension if not exists pgcrypto;

create table if not exists public.public_routine_publications (
  id uuid primary key default gen_random_uuid(),
  routine_id uuid not null unique references public.routines (id) on delete cascade,
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  public_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.public_routine_versions (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.public_routine_publications (id) on delete cascade,
  version_number integer not null check (version_number > 0),
  snapshot jsonb not null,
  storage_path text not null unique,
  status text not null default 'active' check (status in ('active', 'superseded', 'revoked')),
  published_at timestamptz not null default now(),
  superseded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (publication_id, version_number)
);

alter table public.public_routine_publications
  add column if not exists active_version_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'public_routine_publications_active_version_id_fkey'
  ) then
    alter table public.public_routine_publications
      add constraint public_routine_publications_active_version_id_fkey
      foreign key (active_version_id)
      references public.public_routine_versions (id)
      on delete set null;
  end if;
end $$;

create unique index if not exists idx_public_routine_versions_active
  on public.public_routine_versions (publication_id)
  where status = 'active';

create index if not exists idx_public_routine_publications_trainer
  on public.public_routine_publications (trainer_id);

create index if not exists idx_public_routine_versions_publication
  on public.public_routine_versions (publication_id, version_number desc);

alter table public.public_routine_publications enable row level security;
alter table public.public_routine_versions enable row level security;

drop policy if exists "public_routine_publications_trainer_select" on public.public_routine_publications;
create policy "public_routine_publications_trainer_select"
  on public.public_routine_publications for select
  using (trainer_id = auth.uid());

drop policy if exists "public_routine_publications_trainer_write" on public.public_routine_publications;
create policy "public_routine_publications_trainer_write"
  on public.public_routine_publications for all
  using (trainer_id = auth.uid())
  with check (
    trainer_id = auth.uid()
    and exists (
      select 1
      from public.routines r
      where r.id = routine_id
        and r.trainer_id = auth.uid()
    )
  );

drop policy if exists "public_routine_versions_trainer_select" on public.public_routine_versions;
create policy "public_routine_versions_trainer_select"
  on public.public_routine_versions for select
  using (
    exists (
      select 1
      from public.public_routine_publications p
      where p.id = publication_id and p.trainer_id = auth.uid()
    )
  );

drop policy if exists "public_routine_versions_trainer_insert" on public.public_routine_versions;
create policy "public_routine_versions_trainer_insert"
  on public.public_routine_versions for insert
  with check (
    exists (
      select 1
      from public.public_routine_publications p
      where p.id = publication_id and p.trainer_id = auth.uid()
    )
  );

drop policy if exists "public_routine_versions_trainer_update" on public.public_routine_versions;
create policy "public_routine_versions_trainer_update"
  on public.public_routine_versions for update
  using (
    exists (
      select 1
      from public.public_routine_publications p
      where p.id = publication_id and p.trainer_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.public_routine_publications p
      where p.id = publication_id and p.trainer_id = auth.uid()
    )
  );

insert into storage.buckets (id, name, public)
values ('public-routine-pdfs', 'public-routine-pdfs', false)
on conflict (id) do update set public = false;

drop policy if exists "public_routine_pdfs_trainer_select" on storage.objects;
create policy "public_routine_pdfs_trainer_select"
  on storage.objects for select
  using (
    bucket_id = 'public-routine-pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "public_routine_pdfs_trainer_insert" on storage.objects;
create policy "public_routine_pdfs_trainer_insert"
  on storage.objects for insert
  with check (
    bucket_id = 'public-routine-pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "public_routine_pdfs_trainer_update" on storage.objects;
create policy "public_routine_pdfs_trainer_update"
  on storage.objects for update
  using (
    bucket_id = 'public-routine-pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "public_routine_pdfs_trainer_delete" on storage.objects;
create policy "public_routine_pdfs_trainer_delete"
  on storage.objects for delete
  using (
    bucket_id = 'public-routine-pdfs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
