# Plano de escala da Disparei para 1.000 usuários

## Objetivo

Preparar a Disparei para até 1.000 sessões de WhatsApp conectadas, centenas de campanhas iniciadas simultaneamente e grandes volumes de destinos em grupos, sem perder mensagens, criar duplicações internas ou provocar quedas generalizadas das sessões.

A criação das campanhas deve continuar rápida. A entrega efetiva será controlada conforme a capacidade segura de cada número e do WhatsApp.

## Metas de confiabilidade

- 1.000 sessões conectadas simultaneamente.
- Até 300 campanhas iniciadas em um pico.
- Até 1 milhão de destinos aguardando processamento.
- Falha de um processo afetando apenas suas próprias sessões.
- Nenhum servidor físico concentrando mais de 15% das sessões.
- Nenhuma perda causada pela fila interna.
- Nenhum reenvio automático de entrega incerta.
- API do painel com resposta P95 inferior a 500 ms.
- Recuperação de worker em até cinco minutos, sem sessão duplicada.
- Disponibilidade mensal das sessões acima de 99,5%.
- Deploy sem reconexão em massa.
- Sete dias contínuos no teste de 1.000 sessões antes da liberação.

Não existe garantia de duplicação zero entre a entrega ao WhatsApp e a confirmação da resposta. Esses casos devem ser marcados como `uncertain`, nunca reenviados automaticamente sem uma política explícita.

## Arquitetura proposta

```mermaid
flowchart LR
    U[Usuários] --> LB[Balanceador]
    LB --> API[API e painel - 3 ou mais réplicas]
    API --> DB[Postgres - fonte da verdade]
    API --> O[Outbox transacional]
    O --> B[Broker durável particionado]
    B --> P[Planejador de campanhas]
    P --> F[Agendador justo por conta]
    F --> R[Roteador de sessões]
    R --> S1[Shard de sessões A]
    R --> S2[Shard de sessões B]
    R --> SN[Demais shards]
    S1 --> WA[WhatsApp]
    S2 --> WA
    SN --> WA
    S1 --> AUTH[Credenciais cifradas com versão e fencing]
    S2 --> AUTH
    SN --> AUTH
    API --> MEDIA[Processamento de mídia]
    API --> AUX[Afiliados e IA]
    OBS[Métricas, logs e alertas] --> API
    OBS --> B
    OBS --> S1
    OBS --> SN
```

### Componentes separados

- API e painel: autenticação, configurações e criação de campanhas.
- Planejador: transforma campanhas em lotes de destinos.
- Broker: mantém trabalhos duráveis.
- Agendador justo: impede que um cliente monopolize a plataforma.
- Workers de sessão: mantêm sockets e realizam envios.
- Mídia: download, conversão, cache e upload.
- Afiliados e IA: não compartilham processo com sessões.
- Observabilidade: funciona fora dos servidores monitorados.

## Capacidade baseada em peso

O limite de cada worker será calculado a partir da carga real. Cada sessão terá peso dinâmico considerando:

- quantidade de grupos;
- mensagens enviadas e recebidas;
- eventos processados;
- volume de mídia;
- consumo de memória;
- gravações criptográficas;
- frequência de reconexão.

Durante os testes será determinado se cada processo suporta 10, 25 ou 50 sessões. Até o benchmark provar o contrário, o limite inicial deve ser conservador: 20 sessões por processo.

## Proteção das credenciais

- Retirar operações criptográficas do PostgREST/Data API.
- Usar conexão privada e direta com o Postgres.
- Manter credenciais em schema não exposto.
- Criptografar os dados com chave externa ao banco.
- Serializar operações por sessão.
- Usar transações atômicas.
- Adicionar versão crescente às credenciais.
- Exigir `worker_id`, `lease_version` e `credential_version` em cada gravação.
- Rejeitar gravações de workers antigos.
- Nunca restaurar automaticamente uma versão antiga de chaves.
- Registrar métricas, nunca o conteúdo das credenciais.

### Troca de worker

Um novo worker só assume quando:

1. O anterior foi drenado ou declarado morto.
2. O lease expirou.
3. A última gravação foi confirmada.
4. Um novo fencing token foi emitido.
5. Não existe outro socket ativo.
6. A nova sessão carregou o estado completo.

Se não houver certeza, a sessão fica em recuperação e não inicia dois sockets concorrentes.

## Fila de disparos

O Postgres será a fonte da verdade. O broker será responsável pelo transporte.

1. A API grava campanha e outbox na mesma transação.
2. Um relay publica a outbox no broker.
3. O planejador expande destinos em blocos.
4. O agendador distribui capacidade entre contas.
5. O roteador encaminha cada trabalho ao proprietário da sessão.
6. O worker registra `sending` antes do envio.
7. Após a resposta, registra `accepted`, `failed` ou `uncertain`.
8. Um reconciliador compara banco e broker continuamente.

### Estados de uma mensagem

- `pending`
- `scheduled`
- `leased`
- `sending`
- `accepted`
- `failed`
- `uncertain`
- `cancelled`

Cada trabalho terá identificador idempotente. Mensagens `uncertain` exigirão decisão explícita ou regra previamente configurada.

### Evitar bloqueio de fila

- timeout por trabalho;
- quarentena;
- fila de mensagens mortas;
- concorrência limitada;
- ordenação somente onde necessária;
- circuit breaker por grupo e por sessão.

## Infraestrutura

- mínimo de três nós para API e serviços administrativos;
- pool separado de nós para sessões;
- Postgres gerenciado ou cluster com réplica e failover testado;
- broker com quorum e armazenamento persistente;
- Redis apenas para cache, locks auxiliares e limites;
- armazenamento compatível com S3 para mídia;
- observabilidade em servidor separado;
- backups testados;
- nenhum compartilhamento de recursos com CRM ou Elevapay.

Aumentar somente a VPS atual não resolve o ponto único de falha.

## Deploy sem desconexão em massa

Antes de encerrar um worker:

1. Marcar como `draining`.
2. Parar de receber novos trabalhos.
3. Concluir ou devolver trabalhos em andamento.
4. Persistir credenciais.
5. Confirmar ausência de operações pendentes.
6. Fechar sockets.
7. Liberar leases.
8. Encerrar o processo.

Publicação progressiva:

- cinco números internos;
- 5% dos workers;
- 25%;
- 50%;
- 100%.

A publicação para automaticamente se aumentarem logouts, erros criptográficos, falhas de credenciais ou entregas incertas.

O Baileys deve permanecer fixado em uma versão. Atualizações passam por homologação e canário; nunca são automáticas.

## Observabilidade

### Métricas por sessão

- estado atual e tempo conectada;
- reconexões e logouts;
- erros `Bad MAC`;
- falhas ao salvar credenciais;
- duração das operações criptográficas;
- memória e CPU;
- mensagens enviadas;
- entregas incertas;
- tamanho do buffer offline.

### Métricas da plataforma

- tamanho e idade da fila;
- campanhas por conta;
- tempo de conclusão;
- erros do banco;
- latência do broker;
- consumo de mídia;
- distribuição das sessões;
- disponibilidade por worker;
- carga por servidor.

### Alertas

- queda de mais de 2% das sessões em cinco minutos;
- qualquer falha persistente de credenciais;
- dois workers disputando a mesma sessão;
- crescimento contínuo da fila;
- memória crescendo após aquecimento;
- servidor concentrando sessões demais;
- banco ou broker próximos do limite.

## Segurança e isolamento

- isolamento de dados por `account_id`;
- credenciais cifradas;
- rotação de segredos;
- auditoria dos acessos administrativos;
- remoção de telefones e chaves dos logs;
- limites por plano;
- retenção e exclusão de dados;
- testes contra acesso cruzado entre contas;
- plano LGPD e resposta a incidentes;
- políticas contra abuso e envio indevido.

## Fases de execução

### Fase 0 - Medir a realidade

Duração: 7 dias.

Instrumentar os números atuais e medir consumo por sessão, grupos, campanhas, horários, destinos, mídia, operações criptográficas, memória, reconexões e latência do banco.

Entrega: modelo real de carga e dimensionamento inicial.

### Fase 1 - Corrigir a fundação

Duração estimada: 2 semanas.

- credenciais transacionais;
- fencing token;
- leases tolerantes a falhas;
- desligamento gracioso;
- histórico de sessões;
- status verdadeiro no painel;
- liberação dos estacionados em lotes pequenos.

Gate: 48 horas com as sessões atuais sem perda provocada pela infraestrutura.

### Fase 2 - Criar a nova fila

Duração estimada: 2 semanas.

- outbox;
- broker durável;
- estados de entrega;
- idempotência;
- reconciliador;
- fila de quarentena;
- agendamento justo por cliente.

Gate: reiniciar qualquer componente sem perder ou duplicar trabalho interno.

### Fase 3 - Separar os serviços

Duração estimada: 1 a 2 semanas.

Separar sessões, campanhas, mídia, IA, afiliados, sincronização e observabilidade.

Gate: sobrecarregar mídia ou afiliados sem atrasar o heartbeat das sessões.

### Fase 4 - Sharding e múltiplos servidores

Duração estimada: 2 semanas.

- distribuição ponderada;
- sessões fixas por worker;
- drenagem;
- failover com fencing;
- capacidade de reserva;
- limites por servidor.

Gate: desligar um servidor e recuperar sessões sem concorrência ou corrupção.

### Fase 5 - Escala progressiva

| Etapa | Sessões | Pico de campanhas | Fila de teste | Observação |
| --- | ---: | ---: | ---: | ---: |
| A | 100 | 30 | 100 mil destinos | 48 horas |
| B | 250 | 75 | 250 mil destinos | 72 horas |
| C | 500 | 150 | 500 mil destinos | 72 horas |
| D | 750 | 225 | 750 mil destinos | 5 dias |
| E | 1.000 | 300 | 1 milhão de destinos | 7 dias |

Esses valores medem entrada e fila, não autorizam enviar tudo imediatamente. A entrega continua limitada pela capacidade de cada conta.

## Critérios para avançar

Uma etapa só avança se:

- não houver logout causado pela infraestrutura;
- não houver disputa de sessão;
- não houver falha persistente de credenciais;
- não houver perda interna;
- duplicação interna permanecer zerada;
- entregas incertas ficarem abaixo do limite definido;
- memória não apresentar crescimento contínuo;
- banco e broker permanecerem abaixo de 70% da capacidade;
- um worker puder ser substituído com segurança;
- a fila recuperar o atraso dentro do SLO.

Se algum critério falhar, volta-se à etapa anterior.

## Prazo e equipe

Estimativa prudente: 10 a 16 semanas.

Equipe recomendada:

- dois desenvolvedores backend;
- um profissional de infraestrutura/SRE;
- um QA focado em carga e falhas;
- responsável de produto pelas regras de envio e comunicação.

## Definição de pronto

A Disparei estará pronta para anunciar capacidade de 1.000 usuários quando:

- 1.000 sessões permanecerem conectadas por sete dias;
- uma máquina inteira puder cair sem incidente geral;
- deploy não provocar reconexões em massa;
- mensagens internas não forem perdidas;
- entregas incertas tiverem tratamento seguro;
- credenciais não forem sobrescritas por workers antigos;
- painel mostrar estados reais;
- alertas forem testados;
- recuperação e rollback estiverem documentados;
- o teste utilizar tráfego semelhante ao de produção.

## Primeira ação

Instrumentar as sessões atuais durante sete dias e transformar o tráfego real em um modelo de capacidade. Comprar infraestrutura antes dessa medição ainda seria dimensionamento por hipótese.
