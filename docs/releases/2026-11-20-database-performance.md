# Otimização aplicada ao banco de produção — 20/11/2026

Mudanças autorizadas pelo usuário e aplicadas diretamente ao projeto Supabase de produção. Nenhuma migração para a VPS foi realizada. O serviço continuou rodando; não houve reinício nem envio de mensagens de teste.

## Solução aplicada

Criados separadamente, com `CREATE INDEX CONCURRENTLY`, cinco índices:

- `affiliate_offer_deliveries_dispatch_idx`: busca de entrega por disparo, sem varrer histórico.
- `envios_grupo_session_active_claim_idx`: contagem e seleção de lote ativo por sessão.
- `captured_offers_pilot_active_schedule_idx`: ofertas agendadas/em envio por automação e conta.
- `envios_grupo_error_attempt_idx`: auditoria de tentativas com erro por data.
- `envios_grupo_account_session_due_priority_idx`: mensagens pendentes por conta, sessão e prioridade, com as colunas necessárias às buscas da fila.

Todos os cinco foram confirmados `indisvalid=true` e `indisready=true`. Tamanho somado no pós-teste: aproximadamente 2,7 MB. Executado ANALYZE convencional em `envios_grupo`, `captured_offers` e `affiliate_offer_deliveries`. Nenhum histórico foi removido; não foi executado VACUUM FULL.

Além dos índices, `claim_whatsapp_jobs` passou a filtrar sessões sem nenhuma mensagem vencida e apta a tentativa **antes** do limite de sessões por rodada. As condições são as mesmas condições necessárias de conta, sessão, status pendente, horário agendado e próxima tentativa dos dois ramos de candidatos.

A versão anterior podia gastar as 50 vagas em sessões ociosas com `last_queue_claimed_at` nulo e excluir sessões posteriores com mensagem pronta. O teste com 84 sessões reproduziu essa exclusão na função original e passou na versão nova.

Foram preservados a assinatura da função, os bloqueios `FOR UPDATE ... SKIP LOCKED`, o fencing por worker/lease/token, as prioridades, as regras de lote ativo e os limites existentes. As permissões finais continuam: `anon` e `authenticated` sem execução; `service_role` com execução.

A publicação da função foi transacional, com `lock_timeout=2s` e verificação do MD5 da definição anterior para abortar se outra versão tivesse sido publicada durante a preparação.

## Testes e medições

Os 12 cenários executaram uma cópia integral da função nova em tabelas temporárias, dentro de uma transação encerrada por ROLLBACK. Nenhuma chamada de teste reivindicou mensagens reais. Cenários: sessão apta após 83 sessões ociosas, horário futuro, retentativa futura, worker incorreto, conta inativa, isolamento de conta, prioridade manual, não misturar lotes ativos, retomada do manual, prioridade 1x1, limite de cinco destinos ativos e limite de concorrência da conta. O teste de exclusão da sessão 84 falhou na função original, confirmando a regressão.

Planos foram confirmados com leituras reais e EXPLAIN; a inspeção de plano de UPDATE usou EXPLAIN **sem** ANALYZE e não executou atualização. Não chamar `EXPLAIN ANALYZE claim_whatsapp_jobs(...)` na produção, pois essa função reivindica trabalho.

A medição das leituras equivalentes da escolha de mensagens para 50 sessões caiu de 6601,846 ms, com 17408 páginas lidas do disco, para 2,735 ms, com uma página lida. A consulta equivalente é de leitura; isso não significa que toda execução da RPC ou todo envio leve 2,735 ms. Há diferenças de cache/carga entre as amostras.

Nas três medições de leitura após os primeiros quatro índices, medianas SQL: seleção de sessões 1,801 ms; leituras de ofertas ativas 1,237 ms; histórico de erros 0,088 ms; busca de afiliado com identificador inexistente 0,098 ms. São tempos de execução SQL, sem latência HTTP, e consultas específicas, não duração do envio completo.

### Tráfego real

Janelas curtas de cerca de 26 segundos; não houve reset das estatísticas:

| Operação | Janela anterior ao quinto índice/filtro de sessões | Janela após todas as mudanças |
| --- | --- | --- |
| `claim_whatsapp_jobs` | 16 chamadas, média 79,261 ms | 17 chamadas, média 39,573 ms |
| `run_pilot_maintenance` | 18 chamadas, média 274,070 ms | 15 chamadas, média 187,144 ms |
| Busca de entrega de afiliado | 17 chamadas, média 0,917 ms | 20 chamadas, média 0,795 ms |

A janela final foi coletada das 10:36:56 às 10:37:22 de São Paulo. Os números não são benchmark controlado nem garantia de latência futura. O benefício da busca de afiliados em relação à auditoria inicial também aparece nos planos: passou de varredura completa para índice, e a média histórica inicial era 16,06 ms.

## Verificação do serviço

Após as mudanças: `/ready` HTTP 200; 84 sessões carregadas, 62 conectadas, 11 aguardando QR e 11 com falha. Fila em execução, 953 envios bem-sucedidos desde o início do processo e zero resultados incertos no contador. Nenhuma espera por lock no pós-teste.

O piloto tinha três falhas acumuladas por timeout no contador final, portanto as mudanças não demonstram eliminação de todos os incidentes. Não foram encontrados logs de novos `statement timeout` a partir de 10:36:30, período que abrange a publicação da função otimizada. O campo `lastError` do piloto conserva o último erro histórico mesmo após novas execuções bem-sucedidas.

## Arquivos e recuperação

- Migração de índices: `supabase/migrations/20261120103000_database_hot_path_indexes.sql`.
- Variante concorrente: `deploy/sql/20261120_supabase_performance_indexes_concurrent.sql`, executar cada declaração fora de transação.
- Função aplicada: `supabase/migrations/20261120103500_skip_idle_dispatch_lanes.sql`.
- Pós-teste: `supabase/verification/20261120_database_hot_path_indexes.sql`.
- Regressões isoladas: `supabase/verification/20261120_idle_dispatch_lanes_regression.sql`.
- Definição anterior exata da função: `supabase/rollback/20261120103500_skip_idle_dispatch_lanes.sql`.

A migração normal dos índices usa IF NOT EXISTS sem CONCURRENTLY para compatibilidade com deploy transacional e criação de banco vazio. Em produção os índices já existem e não serão reconstruídos no replay. Não houve push ao GitHub. Não remover índices nem restaurar a função sem revisar o estado atual e as publicações posteriores.

## Limites e próximos pontos de atenção

Os gargalos comprovados de índices e seleção de sessões foram tratados. A função de manutenção ainda tem trabalho mensurável; não foram alteradas regras de compactação, retenção, janelas ou intervalos do piloto. CPU, memória e IOPS do host Supabase não foram medidos nesta intervenção. Uma janela maior pode revelar contenção ou custo que não apareceu no pós-teste curto.
