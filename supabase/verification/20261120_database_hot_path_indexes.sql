-- Read-only postflight. All five indexes must be ready and valid.
select c.relname as index_name, i.indisvalid, i.indisready,
       pg_size_pretty(pg_relation_size(c.oid)) as size
from pg_class c
join pg_index i on i.indexrelid = c.oid
where c.relnamespace = 'public'::regnamespace
  and c.relname in (
    'affiliate_offer_deliveries_dispatch_idx',
    'envios_grupo_session_active_claim_idx',
    'captured_offers_pilot_active_schedule_idx',
    'envios_grupo_error_attempt_idx',
    'envios_grupo_account_session_due_priority_idx'
  )
order by c.relname;

-- These plans must use the new lookup indexes, rather than historical scans.
explain (format json)
select affiliate_url, external_item_id, provider
from public.affiliate_offer_deliveries
where group_dispatch_id = '00000000-0000-0000-0000-000000000000'::uuid
limit 1;

explain (format json)
select status, last_error_code, erro
from public.envios_grupo
where last_attempt_at >= now() - interval '30 minutes'
  and last_error_code is not null
limit 200;
