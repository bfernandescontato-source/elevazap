-- Production indexes applied individually with CONCURRENTLY on 2026-11-20.
-- This idempotent migration also supports transaction-based deployment and
-- empty database bootstrap. Production already has these indexes, so replay
-- does not rebuild them. Keep the concurrent deployment file outside BEGIN.

CREATE INDEX IF NOT EXISTS affiliate_offer_deliveries_dispatch_idx ON public.affiliate_offer_deliveries (group_dispatch_id) WHERE group_dispatch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS envios_grupo_session_active_claim_idx ON public.envios_grupo (whatsapp_session_id, claimed_at, created_at) INCLUDE (lote_id) WHERE status IN ('enfileirado','processando');

CREATE INDEX IF NOT EXISTS captured_offers_pilot_active_schedule_idx ON public.captured_offers (automation_id, account_id, status, scheduled_at, captured_at, id) WHERE status IN ('scheduled','sending');

CREATE INDEX IF NOT EXISTS envios_grupo_error_attempt_idx ON public.envios_grupo (last_attempt_at DESC) WHERE last_error_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS envios_grupo_account_session_due_priority_idx ON public.envios_grupo (account_id, whatsapp_session_id, (CASE WHEN priority = 'high' THEN 0 ELSE 1 END), scheduled_at, created_at) INCLUDE (lote_id, next_attempt_at, id, attempts, priority) WHERE status = 'pendente';
