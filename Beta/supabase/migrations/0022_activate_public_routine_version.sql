-- Activate a stored public PDF and supersede the prior version atomically.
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
    where v.id = p_version_id
      and v.publication_id = p_publication_id
      and v.status = 'superseded'
  ) then
    raise exception 'version does not belong to publication or is not pending activation';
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

revoke all on function public.activate_public_routine_version(uuid, uuid, uuid) from public;
grant execute on function public.activate_public_routine_version(uuid, uuid, uuid) to service_role;
