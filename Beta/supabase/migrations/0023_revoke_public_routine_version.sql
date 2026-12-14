-- Revoke a public routine PDF and clear its active pointer atomically.
create or replace function public.revoke_public_routine_version(
  p_publication_id uuid,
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

  update public.public_routine_versions
  set status = 'revoked', superseded_at = now()
  where publication_id = p_publication_id and status = 'active';

  update public.public_routine_publications
  set active_version_id = null, updated_at = now()
  where id = p_publication_id and trainer_id = p_trainer_id;
end;
$$;

revoke all on function public.revoke_public_routine_version(uuid, uuid) from public;
grant execute on function public.revoke_public_routine_version(uuid, uuid) to service_role;
