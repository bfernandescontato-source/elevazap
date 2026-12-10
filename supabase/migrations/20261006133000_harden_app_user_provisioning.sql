-- Only server-controlled app metadata may automatically provision an account owner.
-- User metadata is editable by the authenticated user and must never define tenancy.
create or replace function public.handle_new_app_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_account uuid; v_source text;
begin
  v_account := nullif(new.raw_app_meta_data->>'account_id','')::uuid;
  v_source := nullif(new.raw_app_meta_data->>'provisioning_source','');
  if v_account is null or v_source not in ('hubla', 'internal_admin') then return new; end if;
  insert into public.app_users(id,email,name,role,status,approved_at,account_id)
  values (new.id, lower(new.email), nullif(trim(coalesce(new.raw_user_meta_data->>'name','')),''),
          'admin','active',now(),v_account)
  on conflict (id) do update set email=excluded.email,name=excluded.name,account_id=excluded.account_id,updated_at=now();
  return new;
end $$;

revoke all on function public.handle_new_app_user() from public;
