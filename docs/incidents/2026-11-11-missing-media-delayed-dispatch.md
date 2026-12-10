# Mídia ausente atrasou o disparo seguinte em 11/11/2026

Horários em America/Sao_Paulo.

## Evidências de produção

- Lote `cf95b758-0ae5-4781-b632-2beedb24cf2f`, ÓLEO KERASTASE, agendado para 11h: quatro itens em erro, cada um com três tentativas. Erro `storage.createSignedUrl: Object not found`, classificado anteriormente como `DATABASE_ERROR`. Nenhum `sent_at` preenchido.
- Última falha do lote às 11:31:18.476.
- Lote `99392ba8-062a-4409-bcdb-3c34b268a376`, TOALHA MICROFIBRA, agendado para 11h20: primeira reivindicação às 11:36:18.778, quatro itens enviados entre 11:36:36.906 e 11:36:38.555, sem tentativas com erro.
- Ambos usaram a mesma sessão. O tratamento de qualquer falha chamava `record_whatsapp_session_failure`, inclusive quando a transmissão ao WhatsApp sequer havia começado. A proteção da sessão tem pausa padrão de cinco minutos.
- Após os envios, serviço pronto, banco acessível, fila ativa e circuito da sessão fechado.

## Correção preparada

- Classificar `storage.createSignedUrl: Object not found` como `MEDIA_NOT_FOUND`, terminal na primeira tentativa, sem reagendamento automático.
- Não registrar falhas de assinatura de mídia no circuito da sessão WhatsApp. Erros temporários de armazenamento continuam com retentativas do item, preservando a disponibilidade da conexão.
- Manter proteção da sessão para falhas reais do WhatsApp e a reconciliação de resultados incertos.
- Testes executam o tratamento real de falhas com persistência simulada: oito destinos com mídia ausente, indisponibilidade temporária do armazenamento e falha real de conexão.

## Validação e publicação

Compilação local aprovada; 116 testes em 25 arquivos aprovados. Publicação pendente de autorização explícita após bloqueio da revisão automática ao transferir código e testes para a VPS. Não houve reenvio de mensagens nem alteração de dados de produção nesta correção.

Isso elimina o bloqueio causado por essa classe de erro; não garante horário exato diante de indisponibilidade do banco, rede ou WhatsApp. A ausência do arquivo original ainda precisa ser resolvida para reenviar o lote das 11h.
