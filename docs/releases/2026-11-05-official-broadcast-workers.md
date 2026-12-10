# Disparos oficiais: trabalhadores contínuos

Mudança solicitada para preparar uma campanha de 10 mil contatos.

- Cada rodada prepara fluxo, template e etapa inicial uma vez; escopo local à conexão.
- Reserva persistente de até 240 destinatários; concorrência máxima de 60, sem aumentar o limite anterior.
- Trabalhadores ocupam vagas livres sem barreira entre contatos; prazo de 90 segundos para iniciar novos envios.
- Status da campanha é consultado a cada segundo, compartilhado entre trabalhadores.
- Atualização dos destinatários agrupada em uma transação, condicionada ao token/validade da reserva e ao status processing. Reconcilia o status já recebido no log da Meta.
- Mantém logs individuais duráveis, antes de criar o flow_run. Não agrupa os logs em memória.
- Restrições de conta/template/taxa pausam campanhas da mesma conexão pelo retorno síncrono e pelo webhook autenticado. Não pausa por 131026/131049, específicos do destinatário.
- Só retorna à fila quem não iniciou envio. Falhas após a aceitação mantêm a reserva e pausam, impedindo reenvio automático ambíguo.
- Finalização não reativa nem conclui uma campanha pausada pelo webhook.

## Validação

160 testes do módulo oficial passaram no checkout local; compilação Next.js da cópia isolada de produção passou.
Banco: teste transacional com rollback verificou reserva de 240, exclusão de segundo trabalhador, token de atualização e preservação de pausa. Nenhum destinatário de teste persistido, nenhuma mensagem enviada.
A função nova é SECURITY INVOKER, executável apenas por service_role.

A suíte completa local tem uma falha preexistente no teste textual de sincronização de grupos e erros de tipos preexistentes em meta-relay.test.ts. A cópia da versão em produção tem duas falhas preexistentes em verificações textuais de isolamento, fora dos arquivos alterados. A compilação de produção passou sem ignorar validação de tipos.

## Publicação

Base isolada: commit 726b4df13f5bba9ab5d6e3692f6b1a49e30e2f5e, usado pela imagem atual do painel na VPS. Preservado o uso de additionalMessagesForFlow na versão publicada. Outras alterações locais não incluídas.
Migração: 20261105212003_official_broadcast_rolling_workers.sql (aplicada ao Supabase).
Imagem publicada: disparei-web:official-rolling-20261105 (VPS, www.disparei.pro).
Smoke test isolado: login 200 e process-batch com UUID inexistente 200/hasMore=false; nenhuma mensagem enviada.
Backup de configuração: /data/coolify/applications/raozw79imtek8ctcsr7tmk22/docker-compose.pre-official-rolling-20261105.yaml.
A publicação usa imagem local e fonte isolada em /tmp/elevazap-official-rolling-release na VPS. Não foi feito push ao GitHub; incluir as alterações deste checkout antes de um próximo deploy a partir do Git para preservá-las.
Consulta direta à Meta após a implementação: número conectado, qualidade YELLOW, throughput STANDARD, whatsapp_business_manager_messaging_limit=TIER_250. A atualização não aumenta esse limite.
A migração é compatível com a versão anterior; retorno de imagem não exige remover funções nem dados.


## Revisão: remover pausa automática por restrições da Meta

A pedido do usuário, retirada a pausa automática por códigos de restrição/taxa (incluindo 131048 e HTTP 429), tanto no retorno síncrono quanto no webhook. Cada falha segue registrada por destinatário; os trabalhadores continuam com os próximos contatos. Falhas de preparação propagam erro sem marcar a campanha como pausada. Mantidas a pausa manual e a proteção em falhas locais posteriores à aceitação de mensagem, para evitar duplicidade.

153 testes do módulo oficial passaram, incluindo continuação da fila após 131048, 130429/429 e 132015, e persistência de falhas do webhook sem alteração de campanhas.
Imagem publicada desta revisão: disparei-web:official-no-meta-pause-20261105. Compilação de produção e smoke test isolado passaram; login e process-batch retornaram HTTP 200. Backup de configuração: docker-compose.pre-no-meta-pause-20261105.yaml.
Nenhuma alteração de banco necessária.
