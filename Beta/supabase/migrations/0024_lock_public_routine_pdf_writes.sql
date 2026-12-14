-- Public routine PDFs are immutable artifacts. Only server-side service_role
-- helpers may create or manage their version rows and Storage objects.

drop policy if exists "public_routine_versions_trainer_insert"
  on public.public_routine_versions;
drop policy if exists "public_routine_versions_trainer_update"
  on public.public_routine_versions;

revoke insert, update, delete, truncate
  on table public.public_routine_versions
  from public, anon, authenticated;

-- The server-only helper performs direct version inserts/deletes with the
-- service-role client; activation and revocation use SECURITY DEFINER RPCs.
grant select, insert, update, delete
  on table public.public_routine_versions
  to service_role;

-- Trainers must not mutate or read stored PDF bytes directly. The public
-- endpoint and lifecycle helpers use service_role against this private bucket.
drop policy if exists "public_routine_pdfs_trainer_select" on storage.objects;
drop policy if exists "public_routine_pdfs_trainer_insert" on storage.objects;
drop policy if exists "public_routine_pdfs_trainer_update" on storage.objects;
drop policy if exists "public_routine_pdfs_trainer_delete" on storage.objects;

-- Bind activation to the exact trainer/publication/version namespace and
-- require the uploaded object to exist before switching the active pointer.
create or replace function public.activate_public_routine_version(
  p_publication_id uuid,
  p_version_id uuid,
  p_trainer_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.public_routine_publications p
    join public.routines r on r.id = p.routine_id and r.trainer_id = p.trainer_id
    where p.id = p_publication_id
      and p.trainer_id = p_trainer_id
  ) then
    raise exception 'publication ownership validation failed';
  end if;

  if not exists (
    select 1
    from public.public_routine_versions v
    join storage.objects o
      on o.bucket_id = 'public-routine-pdfs'
      and o.name = v.storage_path
    where v.id = p_version_id
      and v.publication_id = p_publication_id
      and v.status = 'superseded'
      and v.storage_path = p_trainer_id::text || '/' || p_publication_id::text
        || '/v' || v.version_number::text || '.pdf'
  ) then
    raise exception 'version is invalid, missing its PDF, or outside its publication namespace';
  end if;

  update public.public_routine_versions
  set status = 'superseded', superseded_at = now()
  where publication_id = p_publication_id and status = 'active';

  update public.public_routine_versions
  set status = 'active', superseded_at = null
  where id = p_version_id;

  update public.public_routine_publications
  set active_version_id = p_version_id, updated_at = now()
  where id = p_publication_id;
end;
$$;

revoke all on function public.activate_public_routine_version(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.activate_public_routine_version(uuid, uuid, uuid) to service_role;
revoke all on function public.revoke_public_routine_version(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.revoke_public_routine_version(uuid, uuid) to service_role;

-- Fail migration if authenticated/anonymous direct writes remain available or
-- if the trusted helper role lost the privileges required by its call sites.
do $$
begin
  if has_table_privilege('anon', 'public.public_routine_versions', 'INSERT')
    or has_table_privilege('anon', 'public.public_routine_versions', 'UPDATE')
    or has_table_privilege('authenticated', 'public.public_routine_versions', 'INSERT')
    or has_table_privilege('authenticated', 'public.public_routine_versions', 'UPDATE')
    or has_table_privilege('authenticated', 'public.public_routine_versions', 'DELETE') then
    raise exception 'anonymous/authenticated writes remain on public_routine_versions';
  end if;

  if has_function_privilege('anon', 'public.activate_public_routine_version(uuid,uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.activate_public_routine_version(uuid,uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.revoke_public_routine_version(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.revoke_public_routine_version(uuid,uuid)', 'EXECUTE') then
    raise exception 'anonymous/authenticated can execute privileged public routine lifecycle functions';
  end if;

  if not has_table_privilege('service_role', 'public.public_routine_versions', 'SELECT')
    or not has_table_privilege('service_role', 'public.public_routine_versions', 'INSERT')
    or not has_table_privilege('service_role', 'public.public_routine_versions', 'DELETE')
    or not has_function_privilege('service_role', 'public.activate_public_routine_version(uuid,uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.revoke_public_routine_version(uuid,uuid)', 'EXECUTE') then
    raise exception 'service_role lacks privileges required by public routine PDF helpers';
  end if;
end;
$$;
