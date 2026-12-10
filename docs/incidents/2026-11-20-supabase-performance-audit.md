# Auditoria somente de leitura do Supabase — 20/11/2026

Coleta por Management API em modo `read_only`, iniciada aproximadamente às 10h22 de São Paulo. Nenhuma alteração de dados, índices ou configurações; nenhum VACUUM; nenhum EXPLAIN ANALYZE. Os planos foram obtidos com EXPLAIN sem executar as consultas de aplicação.

## Janela e estado

`pg_stat_statements_info.stats_reset`: 20/11/2026 00:22:19 UTC, equivalente a 19/11/2026 21:22:19 em São Paulo. As métricas acumuladas incluem o período anterior à publicação das correções; não representam exclusivamente a nova versão.

- Banco: 8955 MB.
- Conexões: 29; `max_connections`: 90. Isso não mede limites particulares de cada pool.
- Nenhuma espera por lock nem transação longa ociosa identificada no instantâneo.
- Quatro deadlocks registrados no contador acumulado de banco, cujo `stats_reset` retornou nulo. Não há comprovação da causa ou do horário desses eventos.
- Uma conexão de aplicação foi observada aguardando `DataFileRead` por aproximadamente dois segundos.
- `autovacuum=on`; três trabalhadores configurados; nenhum VACUUM/ANALYZE em andamento na coleta.

## Consultas de maior custo acumulado

| Operação | Chamadas | Média | Máximo | Tempo acumulado |
| --- | ---: | ---: | ---: | ---: |
| `claim_whatsapp_jobs` | 29.138 | 78,74 ms | 2.825,3 ms | 2.294.215 ms |
| `run_pilot_maintenance` | 3.161 | 295,92 ms | 7.110,3 ms | 935.399,5 ms |
| Leitura de `whatsapp_auth_keys` | 59.743 | 10,18 ms | 3.447,2 ms | 608.400,2 ms |
| Upsert de `whatsapp_auth_keys` | 133.293 | 2,98 ms | 7.266,4 ms | 397.204,5 ms |
| Busca em `affiliate_offer_deliveries` por `group_dispatch_id` | 6.131 | 16,06 ms | 190,4 ms | 98.435,9 ms |

Total de execução registrado no snapshot seguinte: aproximadamente 4.985.425 ms. A seleção da fila corresponde a aproximadamente 46% desse tempo acumulado, que não equivale a percentual de CPU.

A definição real de `claim_whatsapp_jobs` faz contagens correlacionadas de trabalho ativo por sessão e por conta, seleção do lote ativo e seleção do primeiro lote devido. É o primeiro alvo de otimização, preservando locks, prioridade e limites de concorrência.

`run_pilot_maintenance` chama `promote_waiting_pilot_offers` e `compact_pilot_schedule_locked` para cada automação atendida. Seu custo não pode ser atribuído apenas à frequência do polling: o claim de manutenção teve média de 0,27 ms, enquanto a execução custou 295,92 ms.

## Índices e planos confirmados

1. `affiliate_offer_deliveries` não tem índice por `group_dispatch_id`. EXPLAIN de busca de um identificador prevê Seq Scan. A consulta é usada pelo caminho de envio, e há 6.131 chamadas nas estatísticas coletadas. Candidato concreto: índice parcial por `group_dispatch_id` não nulo, após validação de compatibilidade com os filtros reais.
2. `envios_grupo` não tem índice por `last_attempt_at`. EXPLAIN da consulta de auditoria por tentativas recentes com `last_error_code IS NOT NULL` prevê Parallel Seq Scan. Isso explica o trabalho amplo dessa consulta; não estabelece que ela seja a causa dos incidentes anteriores. Evitar sua repetição sem índice ou recorte adequado.
3. Os índices principais de autenticação de chaves, sessão, conta, fila pendente e prioridade já existem. Não criar índices duplicados.

## Volume e manutenção

| Tabela | Tamanho total com índices/TOAST |
| --- | ---: |
| `captured_offers` | 2289 MB |
| `envios_grupo` | 1625 MB |
| `group_participant_syncs` | 1240 MB |
| `whatsapp_auth_keys` | 1214 MB |
| `offer_deliveries` | 461 MB |

O planejador estima aproximadamente 1,10 milhão de linhas em `envios_grupo`, 3,19 milhões em `group_participant_syncs` e 825 mil em `captured_offers`. São estimativas, não contagens exatas. `n_live_tup` apresentou valores muito menores em várias tabelas; não usá-lo como contagem exata nem inferir bloat dividindo o tamanho por esse contador.

`whatsapp_auth_keys` apresentou estimativas coerentes próximas de 720 mil linhas vivas e 141 mil versões mortas. Não há VACUUM registrado para essas tabelas no estado atual dos contadores. Isso pede inspeção da manutenção, mas não comprova falha de autovacuum: está habilitado e o limiar padrão é 20% mais 50 versões mortas. Não executar VACUUM FULL automaticamente.

## Próximas correções prioritárias

1. Validar e criar de modo concorrente o índice faltante de `affiliate_offer_deliveries.group_dispatch_id`.
2. Otimizar a seleção da fila a partir dos planos internos, com testes de concorrência, prioridades e exclusão mútua.
3. Reduzir o trabalho de compactação/manutenção do piloto e medir o ganho em uma nova janela.
4. Corrigir a consulta de auditoria e definir retenção para histórico de sincronizações sem excluir dados sem autorização.
5. Avaliar manutenção com VACUUM/ANALYZE convencionais e parâmetros específicos para tabelas de alta atualização, após confirmar capacidade e impacto.

Não há conclusão sobre saturação de CPU, memória ou limite de IOPS: as métricas de host do Supabase não foram coletadas. A ausência de locks no instantâneo não exclui contenção em outros horários. Duplicação de agendadores entre Vercel e Coolify também não foi confirmada.
