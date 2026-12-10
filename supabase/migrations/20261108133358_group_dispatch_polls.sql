begin;
set local lock_timeout = '5s';

alter table public.envios_grupo_lotes add column if not exists poll jsonb;
alter table public.envios_grupo add column if not exists poll jsonb;

alter table public.envios_grupo_lotes drop constraint envios_grupo_lotes_tipo_check;
alter table public.envios_grupo_lotes add constraint envios_grupo_lotes_tipo_check
  check (tipo in ('texto','imagem','video','audio','audio_voz','documento','enquete'));

-- Require structured poll data for polls while preserving all existing messages.
alter table public.envios_grupo_lotes add constraint envios_grupo_lotes_poll_check check (
  case when tipo = 'enquete' then (
    jsonb_typeof(poll) = 'object'
    and jsonb_typeof(poll->'name') = 'string'
    and length(btrim(poll->>'name')) between 1 and 255
    and case when jsonb_typeof(poll->'values') = 'array'
      then jsonb_array_length(poll->'values') between 2 and 12 else false end
    and poll->>'selectableCount' ~ '^(1[0-2]|[1-9])$'
    and media_path is null and not mention_all
  ) is true else poll is null end
);
alter table public.envios_grupo add constraint envios_grupo_poll_check check (
  case when tipo = 'enquete' then (
    jsonb_typeof(poll) = 'object'
    and jsonb_typeof(poll->'name') = 'string'
    and length(btrim(poll->>'name')) between 1 and 255
    and case when jsonb_typeof(poll->'values') = 'array'
      then jsonb_array_length(poll->'values') between 2 and 12 else false end
    and poll->>'selectableCount' ~ '^(1[0-2]|[1-9])$'
    and media_path is null and not mention_all
  ) is true else poll is null end
);
notify pgrst, 'reload schema';
commit;
