# Enquetes nos disparos por QR Code

Publicado em 08/11/2026 em https://www.disparei.pro/disparos.

- Manual > Enquete: pergunta de até 255 caracteres, 2 a 12 alternativas de até 100 caracteres, escolha única ou múltipla.
- Envio imediato ou programado aos grupos da campanha, respeitando o telefone responsável e o isolamento por conta existentes.
- Enquetes são enviadas como poll nativo pelo Baileys; sem arquivo ou menção a todos. Os votos são consultados em cada grupo do WhatsApp.
- API valida conteúdo, alternativas distintas e limite de respostas. O serviço revalida o payload salvo antes de enviar.
- Dados estruturados na coluna poll de envios_grupo_lotes e envios_grupo. Migração aplicada no projeto ckcqlylbehchmgnarkxb: group_dispatch_polls, fonte local 20261108133358_group_dispatch_polls.sql. RLS mantido nas duas tabelas; nenhuma política ou permissão alterada.

## Verificações

21 testes web e 5 testes do serviço passaram nas cópias isoladas das versões publicadas.
Teste de protocolo sem rede gerou pollCreationMessageV3 com segredo de 32 bytes para escolha única e pollCreationMessage para múltipla.
Teste SQL transacional aceitou enquete válida e rejeitou enquete sem payload; rollback sem registros persistidos.
Compilações de produção do painel e serviço passaram. Imagem web testada isoladamente antes da troca.
Troca do serviço realizada somente após métricas indicarem zero envios ativos e zero itens no buffer.
Após publicação: painel HTTP 200; serviço ready=true; 72 sessões totais, 51 conectadas, 13 aguardando QR e 8 com falha, mesmos totais da versão anterior.
Formulário confirmado visualmente no painel publicado, sem criar disparo. Nenhuma enquete de teste enviada.

## Publicação e retorno

Painel: base 301d0b1c44d1227a14c8b0c604d299923139b269 com alteração de vídeo de 50 MB preservada; imagem disparei-web:polls-20261108.
Serviço: base 47006a6df743e8d263db7e1d4f1f74e33d95866c; imagem disparei-whatsapp:polls-20261108. Alterações somente em utils/media.ts, utils/poll.ts e teste poll.test.ts.
Fontes isoladas na VPS: /tmp/elevazap-polls-web-release e /tmp/elevazap-polls-service-release.
Backups de composição: docker-compose.pre-polls-20261108.yaml nas pastas /data/coolify/applications/raozw79imtek8ctcsr7tmk22 e /data/coolify/applications/hsdudqnzftobfoc2cirmxw1y.
Imagens anteriores: disparei-web:video50-20261106 e hsdudqnzftobfoc2cirmxw1y:47006a6df743e8d263db7e1d4f1f74e33d95866c.
Não houve push ao GitHub. Incluir a implementação e migração no próximo deploy pelo Git para preservar a funcionalidade. Uma reversão após criação de enquetes exige pausar esses disparos antes de retornar o serviço antigo, que não reconhece esse tipo.
