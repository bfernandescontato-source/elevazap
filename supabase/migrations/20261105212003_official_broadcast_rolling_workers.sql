create or replace function public.claim_official_broadcast_batch(
  p_broadcast_id uuid,
  p_worker_token text,
  p_limit integer,
  p_lease_seconds integer default 300
) returns setof public.official_broadcast_recipients
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_broadcast public.official_broadcasts%rowtype;
begin
  select * into v_broadcast
  from public.official_broadcasts
  where id = p_broadcast_id
  for update;

  if not found or v_broadcast.status <> 'processing' then return; end if;
  if v_broadcast.worker_lease_until is not null
     and v_broadcast.worker_lease_until >= clock_timestamp() then return; end if;

  -- Uma tentativa interrompida é ambígua: a Meta pode ter aceitado a mensagem antes da queda.
  -- Falhar sem reenviar é a única escolha que preserva a garantia de não duplicidade.
  update public.official_broadcast_recipients r
  set status = 'failed',
      error = 'UNCERTAIN_DELIVERY: processamento interrompido; não reenviado para evitar duplicidade.',
      failed_at = coalesce(r.failed_at, clock_timestamp()),
      lease_token = null,
      lease_expires_at = null
  where r.broadcast_id = p_broadcast_id
    and r.status = 'processing'
    and (r.lease_expires_at is null or r.lease_expires_at < clock_timestamp());

  update public.official_broadcasts
  set worker_lease_token = p_worker_token,
      worker_lease_until = clock_timestamp() + make_interval(secs => least(greatest(p_lease_seconds, 30), 900)),
      last_batch_at = clock_timestamp()
  where id = p_broadcast_id;

  return query
  with candidates as (
    select r.id
    from public.official_broadcast_recipients r
    where r.broadcast_id = p_broadcast_id and r.status = 'queued'
    order by r.created_at
    for update skip locked
    limit least(greatest(p_limit, 1), 240)
  )
  update public.official_broadcast_recipients r
  set status = 'processing',
      attempt_count = r.attempt_count + 1,
      processing_started_at = clock_timestamp(),
      lease_token = p_worker_token,
      lease_expires_at = clock_timestamp() + make_interval(secs => least(greatest(p_lease_seconds, 30), 900))
  from candidates c
  where r.id = c.id
  returning r.*;
end;
$$;

create or replace function public.finish_official_broadcast_batch(
  p_broadcast_id uuid,
  p_worker_token text,
  p_pause boolean default false
) returns table (has_more boolean, completed boolean)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_queued integer;
  v_processing integer;
  v_accepted integer;
  v_failed integer;
  v_status text;
begin
  select b.status into v_status
  from public.official_broadcasts b
  where b.id = p_broadcast_id and b.worker_lease_token = p_worker_token
  for update;
  if not found then return; end if;

  select
    count(*) filter (where r.status = 'queued'),
    count(*) filter (where r.status = 'processing'),
    count(*) filter (where r.status in ('accepted', 'sent', 'delivered', 'read')),
    count(*) filter (where r.status = 'failed')
  into v_queued, v_processing, v_accepted, v_failed
  from public.official_broadcast_recipients r
  where r.broadcast_id = p_broadcast_id;

  update public.official_broadcasts
  set processed = v_accepted + v_failed,
      accepted = v_accepted,
      failed = v_failed,
      status = case
        when p_pause then 'paused'
        when v_status = 'processing' and v_queued = 0 and v_processing = 0 then 'completed'
        else v_status
      end,
      completed_at = case when v_status = 'processing' and not p_pause and v_queued = 0 and v_processing = 0 then clock_timestamp() else completed_at end,
      worker_lease_token = null,
      worker_lease_until = null,
      last_batch_at = clock_timestamp()
  where id = p_broadcast_id;

  return query select (v_status = 'processing' and v_queued > 0 and not p_pause), (v_status = 'processing' and v_queued = 0 and v_processing = 0 and not p_pause);
end;
$$;


-- Atualiza a rodada em uma transação. Não sobrescreve status já aplicado pelo webhook.
create or replace function public.settle_official_broadcast_recipients(
  p_broadcast_id uuid, p_worker_token text, p_results jsonb
) returns integer
language plpgsql security invoker set search_path = pg_catalog, public
as $$
declare v_count integer;
begin
  if jsonb_array_length(p_results) > 240 then raise exception 'Rodada acima do limite'; end if;
  update public.official_broadcast_recipients r
  set status = case when x.status = 'failed' then 'failed' else coalesce(m.status, 'accepted') end,
      meta_message_id = x.meta_message_id,
      flow_run_id = x.flow_run_id,
      sent_at = x.sent_at,
      error = case when x.status = 'failed' then x.error else m.error end,
      delivered_at = m.delivered_at,
      read_at = m.read_at,
      failed_at = case when x.status = 'failed' then clock_timestamp() else m.failed_at end,
      status_payload = m.status_payload
  from jsonb_to_recordset(p_results) as x(id uuid, status text, meta_message_id text, flow_run_id uuid, sent_at timestamptz, error text)
  left join lateral (
    select msg.status, msg.error, msg.delivered_at, msg.read_at, msg.failed_at, msg.status_payload
    from public.official_messages msg
    where msg.meta_message_id = x.meta_message_id
    order by msg.created_at desc limit 1
  ) m on true
  where r.id = x.id and r.broadcast_id = p_broadcast_id
    and r.lease_token = p_worker_token and r.status = 'processing'
    and x.status in ('accepted', 'failed')
    and exists (select 1 from public.official_broadcasts b where b.id = p_broadcast_id
      and b.worker_lease_token = p_worker_token and b.worker_lease_until > clock_timestamp());
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.settle_official_broadcast_recipients(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.settle_official_broadcast_recipients(uuid,text,jsonb) to service_role;
