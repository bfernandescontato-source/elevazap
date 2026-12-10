# Correções de confiabilidade publicadas na VPS — 20/11/2026

Publicação autorizada pelo usuário nesta conversa. Serviço `disparei-whatsapp`, projeto Coolify `hsdudqnzftobfoc2cirmxw1y`. Painel e banco não foram migrados.

## Base e alterações

A produção divergia do checkout local: já continha agrupamento de chaves, preparação de grupos, retenção de sessões Signal, observabilidade e confirmação de envios. Essas implementações foram preservadas. Não publicar o checkout local inteiro sobre essa versão sem reconciliar as diferenças.

A correção de produção foi aplicada em seis módulos executáveis, sobre cópia do sistema de arquivos do contêiner em execução:

- `auth/supabase-auth-state.js`: propagar falhas das consultas individuais de recuperação e não transformar genericamente HTTP 400 em chave ausente.
- `utils/db.js`: conectar o prazo ao cancelamento da requisição quando o cliente suporta `abortSignal`.
- `queue/queue.js`: verificar erros ao consultar a conta, limitar consultas de controle e recuperação da fila e aplicar a classificação de falhas.
- `queue/failure-policy.js`: mídia inexistente é terminal; falhas de armazenamento ou consulta de conta não penalizam a sessão WhatsApp.
- `queue/group-preparation.js`: preservar preparação existente, encerrar somente o socket capturado no prazo excedido e rejeitar a espera após cancelamento, sem executar o tratamento de sucesso de uma operação vencida.
- `routes/http.js`: consultar o banco em `/ready` e detectar recuperação.

## Validação

Checkout local: 136 testes e compilação aprovados.

Imagem real de produção: testes isolados na VPS com rede desabilitada e credenciais fictícias aprovaram agrupamento de 10 mil leituras em 100 requisições (lote de 100 já existente), propagação de erros na recuperação, mídia inexistente terminal, ausência de penalização da sessão por falhas de conta, distinção de erro de banco de assinatura inativa, detecção de queda/recuperação e controle do prazo de envio. Nenhuma mensagem de teste foi enviada.

A fila foi temporariamente pausada em `queue_control`, aguardando zero itens no buffer, zero envios ativos e zero reconciliações pendentes. Depois da troca e da verificação de disponibilidade, `dispatch_enabled` foi restaurado ao valor anterior (`true`).

Verificação após publicação: imagem nova em execução; painel acessando `/ready` com HTTP 200; página de login HTTP 200; banco acessível; fila retomada. As 84 sessões foram carregadas: 62 conectadas, 10 aguardando QR e 12 com falha. Antes: 84 sessões, 62 conectadas, 8 aguardando QR, 2 reconectando e 12 com falha. Foram observados envios automáticos concluídos após a publicação.

## Recuperação e rastreabilidade

Imagem publicada: `disparei-whatsapp:reliability-20261120`.

Imagem de recuperação: `disparei-whatsapp:pre-reliability-20261120`. A imagem original tinha camadas ausentes no Docker e não podia ser reutilizada nem confirmada com `docker commit`; a recuperação foi construída por exportação do sistema de arquivos do contêiner, sem interrompê-lo. Arquivos do volume de retenção não foram incluídos na imagem e permanecem no volume existente.

Backup de composição: `/data/coolify/applications/hsdudqnzftobfoc2cirmxw1y/docker-compose.pre-reliability-20261120.yaml`. Para voltar, usar a imagem de recuperação, pois a referência antiga não é confiável.

Pacote com os seis módulos, Dockerfile, testes isolados e script de publicação: `/tmp/elevazap-prod-reliability-20261120` na VPS. Não houve push ao GitHub. Reconciliar as fontes de produção e o checkout antes de um futuro deploy pelo Git.

Observação posterior: uma consulta de auditoria em `envios_grupo`, filtrando `last_attempt_at` e `last_error_code`, retornou `57014` (prazo da consulta excedido). Isso ocorreu na consulta de diagnóstico; não comprova falha do envio. O plano e os índices dessa consulta ainda precisam ser examinados antes da migração. Não repetir varreduras amplas como teste de disponibilidade.
