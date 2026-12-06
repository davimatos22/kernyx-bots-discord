# Dashboard web do Kernyx — plano (Fase 0)

> **Para agentes:** executar com superpowers:executing-plans, fase por fase. No fim de cada fase:
> `npm run check` verde → commit em português → próxima fase. Pedido original: [`PROMPT.md`](PROMPT.md).

**Objetivo:** um painel no navegador para o lojista (o que hoje é `/painel`, `/admin`, `/config`) e para o
operador do Kernyx (lojas, licenças, sinal de vida, riscos, ativações), sem afrouxar a segurança atual.

**Arquitetura em uma frase:** um processo novo, `kernyx-painel`, que **lê** o banco de cada loja direto e
**nunca grava regra de negócio**: toda ação vira um **comando numa fila** no banco da loja, que o bot daquela
loja executa com os mesmos serviços e handlers de hoje.

**Stack:** Node 24 + `node:http` (como o site atual), HTML gerado no servidor, um CSS e um JS pequenos do
próprio painel, gráficos em SVG gerado no servidor, Prisma 7 (o mesmo), zod, vitest. **Nenhuma dependência
nova.**

---

## 1. Arquitetura

```mermaid
flowchart LR
  subgraph PC["Hoje: PC do dono · Depois: VPS (PM2)"]
    P["kernyx-painel<br/>src/painel · 127.0.0.1:8090<br/>.env da central"]
    W["kernyx-web<br/>src/web · /mp/* e /saude<br/>(sem mudança)"]
    K["Kex/Nyx da central"]
    C["Kex/Nyx dos clientes"]
  end
  B(("Navegador"))
  DB[("PostgreSQL<br/>schema da central + cliente_&lt;id&gt;")]
  D["Discord<br/>OAuth2 + REST"]
  B -- "HTTPS (Caddy: painel.kernyxbot.com.br)" --> P
  P -- "lê (pool pequeno por loja)" --> DB
  P -- "grava comando + pg_notify kernyx_dashboard" --> DB
  K & C -- "LISTEN kernyx_dashboard → executa → grava resultado" --> DB
  P -- "login (identify) e conferência de membro/cargos com o token do bot da loja" --> D
  K & C <--> D
```

### 1.1 Processo separado (opção b) — por quê

| | (a) dentro do `kernyx-web` | **(b) `kernyx-painel` separado** ✅ |
|---|---|---|
| CSP das rotas do Mercado Pago | teria de virar por rota (risco de afrouxar) | intacto: `default-src 'none'`, sem script, sem cookie |
| Falha | um erro do painel derruba o webhook de pagamento | cada um cai sozinho; o PM2 religa |
| Superfície | o mesmo processo com sessões, cookies, scripts, tokens de bots | o site do MP continua mínimo |
| Custo | — | ~60–100 MB a mais e uma porta (`PAINEL_PORT`, padrão 8090) |

O painel roda com o **`.env` da central** (precisa de `DATABASE_URL`, `SECRET_KEY`, `DISCORD_CLIENT_ID` e,
para o login, `DISCORD_CLIENT_SECRET`). Os ajudantes HTTP genéricos (limite de requisições, IP real, leitura
de corpo) saem de `src/web/server.ts` para `src/web/http.ts` e são reaproveitados — sem mudar o comportamento
das rotas do Mercado Pago (o `tests/integration/web.test.ts` continua passando igual).

### 1.2 Ler direto, gravar pela fila

- **Leitura:** as funções de leitura de `src/modules/*` ganham `db: Db = prisma` como **último parâmetro**
  (o bot continua chamando sem `db`, nada muda para ele). O painel passa o banco da loja.
  Consultas que não existem hoje (lista de pedidos com filtros, avaliações, movimentos de estoque, registro,
  tickets fechados, eventos de pagamento, cargos de um cliente) entram como funções novas nos próprios
  módulos, já com `db`.
- **Configurações:** `readSettings(db)` (sem cache) para o painel; `getSettings()` do bot continua igual
  (cache de 15 s), e passa a usar o mesmo parser.
- **Gravação:** **toda** ação (pedido, ticket, produto, estoque, cupom, cliente, configuração, anúncio,
  painel da loja, suspensão de loja, etapa de ativação) vira comando na fila, executado pelo bot da loja.
  Motivos: (1) as funções de gravação usam `audit()` e `getSettings()` globais — passar `db` por todas seria
  uma reescrita grande e arriscada; (2) executando no bot, o registro cai no banco certo **e** os "sinks" já
  existentes atualizam sozinhos o canal de logs, os anúncios e o painel da loja (o mesmo caminho do
  Discord); (3) as permissões são conferidas de novo, no bot, com o membro do servidor.
  Única gravação direta do painel: **sessão/login** (no banco da central) e o **registro de "mostrar chave"**
  (uma linha em `audit_logs` da loja — só registro, sem regra de negócio).
- Alternativa descartada: `AsyncLocalStorage` trocando o `prisma` global por requisição. Riscos: escopo
  implícito vaza entre tarefas assíncronas (timers, sinks, caches de módulo), um esquecimento grava na loja
  errada, e o cache de configurações por processo continuaria misturando lojas.

## 2. Rotas

Tudo no painel (host próprio). `:loja` = id da loja (`kernyx` = a central). GET = página; POST = ação com
CSRF. Rotas de loja sempre conferem o acesso **antes** de qualquer leitura.

| Rota | Quem | O quê |
|---|---|---|
| `GET /` | todos | entra (sem sessão) ou vai para `/lojas` |
| `GET /entrar` · `GET /entrar/retorno` | todos | OAuth2 do Discord (identify, PKCE, `state` de uso único) |
| `POST /sair` · `POST /sair/todos` | logado | encerra esta sessão / todas as do usuário |
| `GET /lojas` | logado | lojas em que a pessoa é admin ou equipe (+ "Central" para operador) |
| `GET /loja/:loja` | equipe | visão geral (vendas, filas, gráfico, licença e bot) |
| `GET /loja/:loja/pedidos` · `/pedidos.csv` · `/pedido/:id` | equipe | lista com filtros, CSV, detalhe |
| `GET /loja/:loja/produtos` · `/produto/:id` · `/categorias` | equipe | catálogo (edição: admin) |
| `GET /loja/:loja/estoque/:produto` | admin | resumo, chaves mascaradas, movimentos |
| `POST /loja/:loja/estoque/:produto/mostrar` | admin | mostra as chaves (registrado no log) |
| `GET /loja/:loja/cupons` | admin | lista e uso |
| `GET /loja/:loja/clientes` · `/cliente/:discordId` | equipe | lista e ficha |
| `GET /loja/:loja/avaliacoes` · `/tickets` · `/ticket/:id` | equipe | listas, detalhe (transcrição na Fase 6) |
| `GET /loja/:loja/registro` | admin | `audit_logs` com filtros |
| `GET /loja/:loja/configuracoes` | admin | o mesmo do `/config` |
| `GET /loja/:loja/sorteios` · `/backups` · `/seguranca` | admin | leitura (Nyx na Fase 6) |
| `POST /loja/:loja/acao` | conforme a ação | grava um comando na fila (tipo + dados) |
| `GET /loja/:loja/comando/:id` | quem pediu / equipe | situação do comando (JSON para o JS; página sem JS) |
| `GET /central` · `/central/loja/:id` · `/central/ativacoes` · `/central/saude` | operador | visão da central |
| `GET /static/*` | todos | CSS, JS, fontes e personagens (só arquivos conhecidos) |
| `GET /saude` | todos | painel e banco de pé (para monitor externo) |

## 3. Tabelas novas (migrações só aditivas)

| Tabela | Onde | Para quê |
|---|---|---|
| `dashboard_sessions` | central (existe vazia nos clientes) | sessão: `tokenHash` (sha256), `discordUserId`, nome, avatar, `expiresAt` (7 dias), `lastSeenAt`, `revokedAt` |
| `dashboard_login_states` | central | `state` do OAuth: `stateHash`, `codeVerifierEnc` (AES-GCM), `returnTo`, `expiresAt` (10 min), `usedAt` |
| `dashboard_commands` | cada loja | a fila (seção 4) |
| `ticket_transcripts` (Fase 6) | cada loja | histórico do ticket fechado, com `expiresAt` (90 dias) |

Todas entram em `TABLES` de `tests/integration/helpers.ts`. Aplicação: central com `npx prisma migrate deploy`,
clientes com `npm run cliente -- atualizar` (hoje não há clientes).

## 4. Fila de comandos

**Tabela `dashboard_commands`:** `id`, `type` (ex.: `order.approve`), `payload` (JSON validado por zod no
painel **e** no bot), `status` (`PENDING` → `RUNNING` → `DONE` | `FAILED` | `EXPIRED`), `requestedBy`
(Discord ID), `requestKey` (**único**: chave de idempotência gerada na página), `createdAt`, `expiresAt`
(15 min), `startedAt`, `finishedAt`, `message` (texto para a pessoa, sem detalhe técnico), `errorCode`
(`ERR-...`), `result` (JSON pequeno, ex.: unidades devolvidas).

**Fluxo:**
1. Painel confere sessão, CSRF, acesso à loja (com o Discord, sem cache, nas ações sensíveis), licença
   (loja suspensa/vencida = só leitura) e a regra do tipo (admin × equipe).
2. Grava o comando. `requestKey` repetido (clique duplo, F5) devolve o **mesmo** comando, não cria outro.
3. `pg_notify('kernyx_dashboard', {tenant, id})`.
4. Cada bot escuta `kernyx_dashboard` (mesmo padrão de `kernyx_payments`: `pg.Client` próprio, religa em
   10 s) e ignora `tenant` diferente do seu `TENANT_ID`. Rede de segurança: a cada 15 s procura `PENDING`
   do próprio banco (aviso perdido).
5. **Reserva:** `updateMany {id, status: PENDING, expiresAt > agora} → RUNNING` (só um executa).
6. **Confere de novo** a permissão com o membro no servidor (`guild.members.fetch`): equipe/admin,
   "ninguém decide o próprio pedido", dinheiro do Mercado Pago só admin.
7. Executa a mesma função do botão (seção 5), grava `DONE` + mensagem, ou `FAILED` + mensagem do erro
   esperado (`AppError.userMessage`) ou `ERR-...` (erro inesperado, detalhe só no log). `audit` do tipo
   `dashboard.command` com quem pediu.
8. Vencidos: `PENDING` com `expiresAt` passado → `EXPIRED` ("o bot estava desligado; nada foi feito").
   `RUNNING` há mais de 5 min (bot caiu no meio) → `FAILED` "confira o pedido antes de tentar de novo"
   (**nunca** re-executa sozinho).

**Idempotência em duas camadas:** `requestKey` único + as transições condicionais que já existem
(`updateMany` com o status de origem). Ações sem trava natural (reenviar entrega, anunciar) ficam protegidas
pelo `requestKey`.

**Configurações:** o comando `settings.update` roda `updateSettings` **no bot** (o cache dele é zerado na
hora). O painel lê sem cache, então não há o que invalidar no painel.

## 5. Ações (comando → o que o bot já faz hoje)

O miolo dos handlers vira funções em `src/discord/actions/*.ts`, usadas **pelo botão e pela fila** (os
handlers continuam só cuidando da tela). Quando a ação vem do painel, a equipe recebe no canal de logs o
mesmo cartão de decisão que o botão mostraria (`paymentDecisionView` etc.), com "pelo painel".

| Comando | Quem | Função de hoje |
|---|---|---|
| `order.approve` | equipe, não o próprio | `confirmPayment` + `deliverToCustomer` |
| `order.reject` | equipe, não o próprio | `rejectPayment` + `notifyCustomer(paymentRejectedDm)` |
| `order.delivered` | equipe, não o próprio | `markOrderDelivered` + `notifyCustomer` + `afterDelivered` |
| `order.resend` | equipe | `getOrderDelivery` + `deliverToCustomer` |
| `order.refund` | equipe (MP: admin), não o próprio | `refundOrder`/`refundAutomaticOrder` + aviso + `processRoleExpirations` |
| `order.recover` | equipe (MP: admin), não o próprio | `recoverOrder` + `deliverToCustomer(recovered)` |
| `order.check` | equipe | `checkOrder(client, id, "staff_check")` |
| `ticket.claim` · `ticket.close` | equipe | `claimTicket` (+ aviso no canal) · `closeTicket` |
| `channel.close` | equipe | `closeOrderChannel` / `closeCartChannel` |
| `customer.block` · `customer.unblock` | equipe | `blockUser` / `unblockUser` |
| `product.*`, `category.*`, `stock.*`, `coupon.*`, `review.hide` | admin | serviços atuais (os sinks atualizam anúncios e painel) |
| `product.announce` · `store.publishPanel` | admin | `publishProductPost` · `publishStorePanel` |
| `settings.update` · `payment.pix` · `payment.mode` | admin | `updateSettings` (+ `audit`, avisos e refresh como no `/config`) |
| `tenant.suspend` · `tenant.reinstate` · `activation.stage` · `activation.note` | operador (bot da central) | `suspendTenant`/`reinstateTenant` + `applyNow` + DM · `applyActivationStage` · `setActivationNote` |

## 6. Login e permissões

- **Aplicativo do Discord:** o do **Kex da central** (`DISCORD_CLIENT_ID` do `.env` da raiz). Variáveis
  novas no `.env` da central: `DISCORD_CLIENT_SECRET`, `PAINEL_URL` (ex.: `http://localhost:8090`; em produção
  `https://painel.kernyxbot.com.br`), `PAINEL_PORT` (padrão 8090), `PAINEL_OPERADORES` (IDs do Discord,
  separados por vírgula). Redirect a cadastrar no Developer Portal: `<PAINEL_URL>/entrar/retorno`.
- **OAuth2:** escopo `identify`, `state` aleatório guardado como hash (uso único, 10 min), PKCE S256 com o
  `code_verifier` cifrado (igual ao `OAuthState` do Mercado Pago), troca do código com o Client Secret.
- **Quem vê cada loja:** com o **token do bot daquela loja** (central: `.env`; cliente:
  `clients/<id>/.env`, lido só no servidor, nunca mostrado), `GET /guilds/:g` (dono e cargos) e
  `GET /guilds/:g/members/:u`. Regra igual a `isAdmin`/`isStaff`: dono do servidor ou cargo com
  Administrador ou `adminRoleId` → **admin**; `supportRoleId` → **equipe**; senão, sem acesso.
  A regra vira uma função pura (`computeStaffAccess`) usada pelo painel **e** pelo bot (na fila).
  Cache de 5 min em memória; as ações conferem de novo sem cache.
- **Admin × equipe:** equipe resolve pedidos e tickets e vê clientes; produtos, estoque, cupons,
  configurações, pagamentos, registro e reembolso do Mercado Pago só admin. Ninguém decide o próprio
  pedido (no painel e de novo no bot).
- **Operador:** só no painel da central (`TENANT_ID=kernyx`) e só para os IDs de `PAINEL_OPERADORES`.
- **Sessão:** cookie `kx_sessao` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` quando `PAINEL_URL` é
  https), 32 bytes aleatórios; no banco só o sha256; 7 dias; "Sair de todos os aparelhos" revoga todas.
- **CSRF:** campo `_csrf` em todo formulário (e cabeçalho `x-csrf` no `fetch`) = HMAC do id da sessão;
  POST sem ele, com sessão vencida ou depois de sair → recusado. Também confere o `Origin`.
- **Limites:** login 10/min por IP; ações 30/min por sessão; páginas 240/min por sessão.
- **CSP:** `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'
  data: https://cdn.discordapp.com https://media.discordapp.net; connect-src 'self'; form-action 'self';
  base-uri 'none'; frame-ancestors 'none'` + `nosniff`, `Referrer-Policy: same-origin` (com `no-referrer` o navegador manda `Origin: null` nos formulários), `no-store`.
- **Isolamento:** toda rota de loja carrega a loja **pelo id da URL** e só depois de conferir o acesso
  do usuário àquela loja; os ids internos (pedido, produto, ticket) são buscados **no banco daquela loja**
  — um id de outra loja simplesmente não existe ali (404).
- **Licença:** loja de cliente com licença `expired` ou `suspended` → painel só leitura (POST recusado com
  403) e aviso no topo com os mesmos textos do bot.

## 7. Segredos e dados

- Nunca aparecem: tokens do bot/MP, `SECRET_KEY`, webhooks, conteúdo de entrega (chaves, links, textos,
  arquivos). Chaves de estoque: mascaradas (`ABCD…WXYZ`), "mostrar" só admin, com linha no registro
  (`stock.keys_revealed`). Chave PIX: `maskPixKey`.
- Dinheiro em centavos, mostrado com `formatBRL`; datas em `America/Sao_Paulo` (`STORE_TIMEZONE`).
- Erros: página/JSON com texto simples + código `ERR-...`; detalhe só no log (serializer atual).

## 8. Conexões ao banco

Cada `tenantDb` abre até 5 conexões. O painel usa clientes próprios com **pool de 2** por loja
(`createPrismaClient(url, { max: 2 })`) e fecha os que ficam 10 min sem uso. Impacto: até `5 + 2 × lojas`
conexões (o pool da central é o padrão, de 5; com 10 lojas ≈ 25). Na revisão de 24/10 a conta inteira foi
refeita (ARQUITETURA §7): o pool que a central usa para ler cada cliente caiu de 5 para 2, e o
`max_connections` recomendado passou a 250.

## 9. Transcrições de ticket (Fase 6)

Guardar o texto ao fechar o ticket (`ticket_transcripts`). Custo: até 500 mensagens × ~150 bytes ≈ 75 KB por
ticket no pior caso (típico < 5 KB). Privacidade: são conversas de compradores (dado pessoal, LGPD): guardar
por **90 dias** e apagar sozinho; visível só para a equipe da loja; constar nos termos/privacidade. Por isso
fica na Fase 6, depois do essencial.

## 10. Mudanças nos módulos existentes

- `database/client.ts`: `createPrismaClient(url, { max? })`.
- `tenant-registry.ts`: `tenantDiscordCredentials(tenant)` (token e servidor do bot — só servidor).
- `settings.service.ts`: `parseSettings(rows)` + `readSettings(db)`.
- `permissions.ts`: `computeStaffAccess` pura + `memberStaffAccess(guild, userId)` para a fila.
- Leitura com `db = prisma`: `stats.service` (`getStoreStats`, `getStoreQueue`, `listQueueOrders`,
  `getTopBuyers`), `product.service` (`getAvailability`, `listAdminProducts`, `getProductIncludingArchived`,
  `listVariants`), `category.service` (`listCategories`), `orders-export` (`ordersCsv`), `order.service`
  (`getOrderById`), `stock.service` (`getStockSummary`), `coupon.service` (`listCoupons`),
  `customer.service` (`getCustomerProfile`), `review.service` (`getStoreRating`), `ticket.service`
  (`getTicketById`), `activation.service` (`listOpenActivations`, `activationCounts`), `backup.service`,
  `giveaway.service`, `moderation.service`.
- Handlers de pagamento/ticket/cliente: miolo extraído para `src/discord/actions/` (comportamento igual,
  testes atuais continuam passando).
- `src/index.ts`: liga a escuta da fila (`listenForDashboardCommands`).

## 11. Fases e tarefas

Cada tarefa: teste que falha → código → teste passa → `npm run check` no fim da fase → commit.

### Fase 1 — base
1. **Env e migração:** `DISCORD_CLIENT_SECRET`, `PAINEL_URL`, `PAINEL_PORT`, `PAINEL_OPERADORES` em
   `env.ts` + `.env.example`; tabelas `dashboard_sessions` e `dashboard_login_states`.
   Testes: `tests/env-painel.test.ts` (opcionais, lista de operadores, URL).
2. **HTTP comum:** `src/web/http.ts` (`RateLimiter`, `clientIp`, `readBody`), usado por `web/server.ts` e
   pelo painel; `src/painel/html.ts` (`html` com escape automático, `raw`). Testes: escape, limites.
3. **Sessão, CSRF e login:** `src/painel/auth/{session,csrf,oauth}.ts`. Testes (`tests/integration/painel-auth.test.ts`):
   login com OAuth simulado cria sessão; sessão vencida/revogada recusada; "sair de todos"; POST sem
   CSRF/Origin errado → 403; `state` usado duas vezes → recusado.
4. **Acesso às lojas:** `computeStaffAccess` (pura), `src/painel/access.ts` (REST com `fetch` trocável,
   cache 5 min), `tenantDiscordCredentials`. Testes: regra admin/equipe/nenhum; REST contra o Discord simulado.
5. **Servidor, layout e visão geral:** `src/painel/server.ts`, `index.ts`, `static/` (CSS, JS, fontes,
   personagens), `/lojas`, `/loja/:loja` (números, gráfico SVG, filas, mais vendidos, melhores clientes,
   estoque baixo, licença, bot online/parado). Leitura com `db` em `stats.service`/`readSettings`.
   Testes (`tests/integration/painel-acesso.test.ts`): **IDOR** (pessoa da loja A não vê a loja B, nem
   trocando o id), não-equipe → 403, loja vencida/suspensa mostra aviso e recusa POST, nada de segredo na página.

### Fase 2 — leitura
Pedidos (filtros, detalhe com linha do tempo `audit_logs` + `payment_events`, canal do pedido, tickets),
CSV (`ordersCsv(db)`), produtos/categorias, estoque (chaves mascaradas + "mostrar" registrado),
cupons, clientes (lista, ficha, cargos com prazo), avaliações, tickets, registro, sorteios e backups.
Testes: filtros, isolamento dos ids de outra loja (404), conteúdo de entrega nunca na página, chave
mascarada e "mostrar" só admin.

### Fase 3 — fila e ações de pedidos e tickets
Migração `dashboard_commands`; `src/modules/dashboard-commands/` (gravar, reservar, concluir, vencer);
`src/discord/actions/` (miolo dos handlers); `src/discord/dashboard-commands.ts` (escuta + execução +
rede de segurança); botões no painel com confirmação e acompanhamento.
Testes (Discord e Mercado Pago simulados): comando executado duas vezes não entrega/reembolsa duas vezes;
mesmo `requestKey` = um comando; ninguém confirma o próprio pedido (painel e bot); reembolso do MP só admin;
comando vencido não roda; bot confere de novo a permissão (quem perdeu o cargo é recusado).

### Fase 4 — edição
Produtos (criar, editar, ativar/desativar, preço, descrição, foto, promoção, variações, entrega, cargo
com prazo, arquivar, anunciar), estoque (contador, chaves por texto/`.txt`), categorias, cupons, clientes
(bloquear/desbloquear), configurações (canais, cargos, prazos, mensagens, cor, publicar painel, PIX, modo
de pagamento; Mercado Pago: link para o fluxo `/mp/conectar` — **não testado com a API real**).
Testes: validação no painel e no bot; equipe não edita; os sinks atualizam anúncios/painel.

### Fase 5 — central do operador
Lojas (módulos, licença Kex/Nyx, teste grátis, sinal de vida, pagamento, sinais de risco), ficha
(`buildStoreReport`), suspender/reativar (fila no bot da central), ativações (fila, prazo de 72 h, etapa e
observação pela fila), saúde (bots parados, avisos do MP pendentes, últimos backups).
Testes: só operador; só na central; suspender pela fila aplica a licença na loja.

### Fase 6 — Nyx e transcrições
Moderação (`mod_actions`), verificação (contagens do registro), configurações de segurança (fila);
`ticket_transcripts` (90 dias, limpeza diária), tela da transcrição, termos/privacidade atualizados.

### Fase 7 — pronto para produção
`kernyx-painel` no `ecosystem.config.cjs`, scripts `painel`/`start:painel`, bloco do Caddy para
`painel.kernyxbot.com.br`, passo a passo em `docs/producao/IMPLANTACAO.md`, ARQUITETURA e SEGURANCA
atualizadas. Nada é contratado nem publicado.

## 12. Riscos

| Risco | O que reduz |
|---|---|
| Bot da loja desligado → ações não rodam | o painel mostra "bot parado" antes; comando vence em 15 min com aviso claro |
| Token de bot de cliente lido pelo painel | só no servidor, nunca em página/log; o painel roda na mesma máquina dos bots |
| Clique duplo / F5 repetindo ação de dinheiro | `requestKey` único + transições condicionais |
| Alguém perde o cargo e continua com sessão | acesso com cache de 5 min; ações conferem sem cache; o bot confere de novo |
| PKCE do Discord não documentado oficialmente | testado contra o OAuth simulado; o primeiro login real confirma (o Client Secret também protege) |
| Mercado Pago real nunca testado | o painel só aciona os fluxos que já existem; marcado na tela |
| Muitas lojas → conexões | pool de 2 por loja no painel, fechamento por inatividade |

## 13. Decisões tomadas sozinho (o dono não precisou ser chamado)

1. Processo separado (`kernyx-painel`), porta 8090, sem `/painel` no caminho (host próprio).
2. HTML no servidor + JS mínimo, sem framework nem biblioteca de gráficos.
3. Toda gravação pela fila (mais seguro e menos código que passar `db` por todas as funções de gravação).
4. Login pelo aplicativo do Kex da central; operador por lista de IDs no `.env` da central.
5. Sessão de 7 dias; comando vale 15 min; acesso em cache por 5 min.
6. Loja vencida/suspensa: tudo só leitura no painel (como pedido), mesmo que o bot ainda deixe a equipe
   resolver pedidos antigos.
7. Comando que travou no meio (bot caiu) não é repetido sozinho: vira "confira antes de tentar de novo".
8. Foto de produto enviada pelo navegador: lida pelo JS e mandada no formulário (até 5 MB); o bot sobe
   para o Discord como faz hoje (`storeProductPhoto`).
9. Transcrições: 90 dias, só a equipe da loja vê.
10. **(Fase 3)** A tela de acompanhamento de um comando só abre para quem pediu ou para um admin da loja.
11. **(Fase 4)** Formulários com arquivo (foto, arquivo de entrega, chaves) vão para `/loja/:loja/acao/envio`,
    que aceita até 12 MB; os outros continuam com 64 KB. O arquivo é lido pelo JavaScript do navegador
    (sem ele, o formulário avisa); o servidor confere tipo e tamanho de novo, e o bot também.
12. **(Fase 4)** Conteúdo sensível na fila (conteúdo de entrega, chaves, foto, arquivo, chave PIX): assim que o
    bot termina, ou quando o comando vence/trava, os dados são trocados por `{removido: true, ...ids}`.
13. **(Fase 4)** Configurações de canal/cargo: o painel manda ao bot só o que mudou (assim um canal antigo
    com problema não trava a troca de outro); nada mudou = aviso, sem comando.
14. **(Fase 4)** Mercado Pago: o painel pede ao bot um link de conexão (o mesmo do botão do Discord, vale
    15 min, só para quem pediu) e liga/desliga o modo. Testar a conta e desconectar ficam no Discord
    (`/config pagamentos`). Nada disso foi testado com a API real.
15. **(Fase 4)** Canal de outro servidor nunca serve numa configuração ou anúncio (`getWritableChannel` confere
    o servidor da loja), porque o bot pode estar em mais de um servidor.
16. **(Fase 4)** `Referrer-Policy: same-origin` em vez de `no-referrer`: com `no-referrer` o navegador manda
    `Origin: null` nos formulários e a conferência de origem recusava todo POST (achado na prévia, não nos
    testes, porque o `fetch` do Node não manda `Origin`).
17. **(Fase 4)** O miolo do `/config` (canais, cargos, tickets, carrinhos, prazos, mensagens, PIX) foi para
    `src/discord/actions/settings.ts`, usado pelo Discord e pela fila; os comandos do Discord não mudaram.
18. **(Fase 5)** A central do operador responde 404 (não 403) para quem não está em `PAINEL_OPERADORES`,
    mesmo sendo admin da loja oficial: para os outros, essas páginas nem existem. A ficha lê também lojas
    pausadas (o banco delas continua lá), com o pool do painel.
19. **(Fase 5)** O aviso da fila (`pg_notify`) leva o schema da loja e o bot ignora aviso de outro schema: o
    aviso do PostgreSQL vale para o banco inteiro, e testes rodando ao lado acordavam o bot de verdade.
20. **(Fase 6)** Segurança pelo painel: verificação (idade mínima, limite de ataque), boas-vindas, registro,
    proteção contra nuke e moderação automática. Ficam no `/seguranca` do Discord: canal e cargo da
    verificação, publicar o painel de verificação, trancar/destrancar e restaurar cópias (mexem em canais
    e cargos na hora e precisam de quem está olhando o servidor).
21. **(Fase 6)** Conversa dos tickets: guardada ao fechar (o mesmo texto do arquivo que já ia para o cliente
    e para o canal de logs), 90 dias, apagada a cada 6 h; tickets fechados antes disso não têm conversa no
    painel. Termos (`site/termos.html`) e privacidade (`07-privacidade.md`) atualizados; o site precisa ser
    publicado de novo no Cloudflare para a mudança aparecer.
22. Migrações do painel (`painel_sessoes`, `fila_de_comandos`, `transcricoes_de_ticket`) **não foram aplicadas
    no banco de verdade**: esperam o "pode aplicar" do dono. Até lá os bots avisam uma vez que a fila não
    existe e seguem funcionando normalmente.
23. **Revisão independente (24/10)**: nenhum achado crítico (sem brecha de permissão, sem acesso entre lojas,
    sem vazamento). Corrigidos com teste: tickets só com a categoria falhavam no bot (horas obrigatórias);
    o painel também vence a fila de loja com o bot parado (conteúdo sensível some); cada bot só procura os
    seus tipos de comando; "travou" é corrigido se a ação terminar depois; a mesma chave com outros dados
    vira outro comando; bloquear conta apagada mantém o nome; campo de escolha mantém o valor atual fora da
    lista; desligar carrinhos guarda a categoria dos pedidos; login preso ao navegador que começou (cookie
    `kx_entrada`); todas as páginas do operador conferem a equipe da central no Discord; chave curta
    mascarada com menos letras.
24. **Limitação conhecida:** "Assumir" pelo painel avisa no canal do ticket, mas o botão "Assumir" da mensagem
    de boas-vindas continua lá (o painel não sabe qual mensagem é). Clicar nele assume no lugar, como antes.

## 14. Visual (rodada 2)

Referência de tom: `docs/dashboard/direcao-visual.html`. Antes e depois de todas as telas, em 1366 e 390 px:
`docs/dashboard/prints/antes/` e `docs/dashboard/prints/depois/` (`npm run painel:previa` +
`npm run painel:prints -- depois`).

1. **Cores e contraste.** Fundo `#080b13`, barra lateral `#0a0e18`, painel `#0d121e`, elevado `#121828`; texto
   `#e6eaf2`, secundário `#98a2b6`, apagado `#7a849b`. Contraste medido (WCAG): o pior caso é o texto apagado
   sobre o elevado, 4,72:1; secundário ≥ 6,9:1; verde, âmbar e vermelho como texto ≥ 6,6:1; placeholder usa o
   apagado (5,25:1). Botão do Discord: branco sobre `#5865f2`, 4,61:1.
2. **Ciano só em quatro lugares:** a ação principal da tela (criar produto/categoria/cupom, publicar anúncio,
   reativar loja, receber pelo Mercado Pago com conta conectada), o item ativo do menu (barra de 2 px + ícone),
   o foco e a barra mais recente do gráfico. "Salvar" comum é botão neutro (`editForm` sem `tone` = neutro).
   Ação perigosa é texto vermelho, com confirmação.
3. **Tipografia:** Inter 400/500/600 de 12 a 28 px (só as fontes que já estavam no projeto); Sora só no
   "kernyx". Números com algarismos tabulares; código do pedido em monoespaçada.
4. **Situação = pontinho + texto curto**, sem etiqueta com borda e sem emoji. Os rótulos do painel ficam em
   `src/painel/labels.ts` (os do Discord não mudaram). Os sinais da ficha da central também têm texto
   próprio no painel (`signalText`): o texto do bot no Discord continua o mesmo.
5. **Ícones próprios** em `src/painel/views/icons.ts` (SVG `<symbol>`, traço 1,6, 16 px). Ícone da aba:
   `assets/painel/icone.svg` (sem ele o navegador pedia `/favicon.ico` e dava 404 no console).
6. **Moldura:** no computador, barra lateral fixa com o menu em grupos (sem título / Catálogo / Atendimento /
   Loja) e as pendências ao lado (pedidos a conferir + pagos sem entrega; tickets abertos); no pé, o plano e a
   conta. No celular (≤ 960 px), barra de cima com um `<details>` que abre o mesmo menu sem JavaScript.
7. **Avisos da loja abaixo do título**, como na referência: o cabeçalho deixa uma marca (`<!--avisos-->`) e a
   moldura põe os avisos ali; página sem cabeçalho recebe os avisos no começo. O aviso de plano vencendo
   (≤ 7 dias) tem o atalho "Renovar".
8. **Tabelas:** cabeçalho pequeno em cinza, linhas de ~44 px, números à direita, tempo relativo com a data
   completa no `title`. No celular cada linha vira um bloco (principal e valor em cima; detalhe e situação
   embaixo; botões numa linha inteira), sem rolagem lateral; o detalhe corta com reticências. Quando uma
   coluna some no celular, o número leva a palavra junto (`5 unid.`, `2 pedidos`, `31 de 100 usos`).
9. **Formulários:** seções com título e explicação à esquerda e campos à direita (empilha no celular), campos
   de 36 px, botão no fim de cada seção. A segurança tem um botão só, dentro do painel, no fim das seções.
10. **Mascotes** só em estado vazio e erro, a 64 px. Entrar: sóbrio, botão com o logo do Discord.
11. **Prévia (`npm run painel:previa`):** dados de exemplo em schemas `loja_test_previa*`, sem login de
    verdade, só em `127.0.0.1`; recusa `NODE_ENV=production` e `PAINEL_URL` com https. Nunca no PM2.
12. **Teste visual (`tests/integration/painel-visual.test.ts`):** abre as telas da loja no Edge/Chrome da
    máquina (playwright-core, sem baixar navegador) em 1366 e 390 px e falha com rolagem lateral, erro no
    console ou bloqueio do CSP; confere também o menu do celular sem JavaScript. Sem navegador, é pulado.

## 15. Revisão (rodada 2)

O que foi conferido e mudado (cada item com teste):

1. **`.env.example` quebrado** (o bloco do painel partiu a explicação do `TENANT_ID`): consertado, com
   `tests/env-files.test.ts` lendo o exemplo pela validação do `env.ts`. O `.env` de verdade e os gerados por
   `npm run cliente -- novo` estavam certos.
2. **Login:** o PKCE (S256, desafio em base64url) está certo. O link não manda mais `prompt=none` (quem nunca
   entrou vê a tela de autorizar). Volta com `error=`: "access_denied" = "você cancelou"; outro motivo aparece
   curto ("motivo: invalid_scope") e vai para o log; motivo estranho vira "desconhecido".
3. **Link do Mercado Pago:** só quem pediu vê (nem outro admin). Cada comando declara o tipo de link
   (`link: "discord" | "mp-connect"`): mensagem do Discord só de `discord.com/channels/...`; conexão do MP só
   `/mp/conectar?t=...`; sempre https, sem usuário/senha no endereço.
4. **Discord:** no máximo 4 consultas ao mesmo tempo no painel todo; 429 espera o `retry_after` (até 5 s) e
   tenta uma vez; bot fora do servidor (Unknown Guild / Missing Access) mostra "O bot não está no servidor da
   loja". Em "Minhas lojas", loja que não deu para conferir não aparece pelo nome (podia mostrar a qualquer
   pessoa o nome da loja de outro cliente): só um aviso com quantas.
5. **Produção:** `dist/painel/index.js` ligado de outra pasta acha `assets/` (o caminho sai do próprio arquivo);
   `/saude` responde; cookies com `Secure` em https; `PAINEL_URL` com caminho, `?` ou `#` é recusado (o painel
   fica na raiz).
6. **Banco:** conta refeita (ARQUITETURA §7); o pool da central para ler cada cliente caiu de 5 para 2;
   `max_connections` recomendado: 250.
7. **Clicar em tudo:** `tests/integration/painel-clica-tudo.test.ts` lê cada formulário do HTML, envia como o
   navegador, o bot executa (Discord simulado, banco de teste) e confere a volta. Achou:
   - "Apagar categoria" aparecia com produto removido na categoria, e o bot sempre recusava: agora só sem
     produto nenhum.
   - Cargos da equipe (admin, suporte, verificado) apareciam para vender: saíram da lista.
   - Erro numa ação ("Nada mudou", "Confira os dados") voltava para "Minhas lojas": agora volta para a tela
     da ação.
   - Ícone da aba faltando (404 no console).
8. **Textos:** mensagens do bot no painel sem emoji, sem o negrito do Discord e com as dicas apontando para o
   painel (ex.: "botão 🟢 Ativar" → "botão "Ativar", em "Situação""); menções `<@id>` no registro viram
   `@id`; plurais sem "(s)". O texto guardado e o do Discord não mudam.
9. **Robustez:** cookie estragado (`%E0%A4%A`) valia erro 500; agora vale "sem sessão".
