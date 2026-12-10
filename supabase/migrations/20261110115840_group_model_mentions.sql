alter table public.modelos_mensagem
  add column if not exists mention_all boolean not null default false;
