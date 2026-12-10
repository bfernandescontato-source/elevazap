-- Repair production instances where the application was deployed before the
-- campaign-safety schema migration. Both changes are idempotent so this is
-- safe for already up-to-date environments.

alter table public.campanhas
  add column if not exists allow_stale_participant_count boolean not null default true,
  add column if not exists participant_data_max_age_seconds integer not null default 900,
  add column if not exists participant_data_stale_grace_seconds integer not null default 3600,
  add column if not exists stale_participant_safety_margin integer not null default 10;

alter table public.campanhas
  drop constraint if exists campanhas_participant_data_max_age_seconds_check,
  add constraint campanhas_participant_data_max_age_seconds_check
    check (participant_data_max_age_seconds between 60 and 86400),
  drop constraint if exists campanhas_participant_data_stale_grace_seconds_check,
  add constraint campanhas_participant_data_stale_grace_seconds_check
    check (participant_data_stale_grace_seconds between 0 and 604800),
  drop constraint if exists campanhas_stale_participant_safety_margin_check,
  add constraint campanhas_stale_participant_safety_margin_check
    check (stale_participant_safety_margin between 0 and 10000);

-- Older installations have a function whose parameter name shadows the
-- rate_limits.window_start column, causing every call to fail at runtime.
create or replace function public.increment_rate_limit(
  p_key text,
  p_scope text,
  p_window_start timestamptz,
  p_expires_at timestamptz
) returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_count integer;
begin
  if nullif(trim(p_key), '') is null
     or nullif(trim(p_scope), '') is null
     or p_window_start is null
     or p_expires_at is null
     or p_expires_at <= p_window_start then
    raise exception 'Parâmetros de limite inválidos.' using errcode = '22023';
  end if;

  delete from public.rate_limits where expires_at < now();

  insert into public.rate_limits(key, scope, count, window_start, expires_at, created_at, updated_at)
  values (p_key, p_scope, 1, p_window_start, p_expires_at, now(), now())
  on conflict (key, scope, window_start) do update
    set count = public.rate_limits.count + 1,
        updated_at = now()
  returning count into current_count;

  return current_count;
end;
$$;

revoke all on function public.increment_rate_limit(text, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.increment_rate_limit(text, text, timestamptz, timestamptz) to service_role;

notify pgrst, 'reload schema';
