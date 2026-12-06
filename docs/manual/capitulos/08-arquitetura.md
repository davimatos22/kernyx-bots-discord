# 8. Arquitetura técnica

<div class="summary-box"><p>Capítulo para desenvolvedores. O Kernyx é uma aplicação Node.js em TypeScript: um único código que roda como vários processos (um por bot, mais o site opcional), todos falando com um PostgreSQL. As regras de negócio ficam separadas do Discord, e todas as operações de dinheiro e estoque usam transações.</p></div>

## 8.1 Tecnologias

| Peça | Versão | Para quê |
|---|---|---|
| Node.js | 22 ou mais (testado na 24) | Execução |
| TypeScript | 7.0 | Linguagem (tipagem estrita) |
| discord.js | 14.27 | API do Discord: gateway, comandos, Components V2, formulários com envio de arquivos |
| Prisma | 7.10 (adaptador `pg`) | Acesso ao banco, migrações, tipos gerados em `src/generated/prisma` |
| PostgreSQL | 16 ou mais | Banco de dados (um *schema* por loja) |
| pg | 8.23 | Conexões diretas (trava de instância e `LISTEN/NOTIFY`) |
| zod | 4.6 | Validação das variáveis de ambiente e das configurações |
| pino | 10.4 | Logs estruturados (JSON em produção), com campos sensíveis escondidos |
| qrcode | 1.5 | Imagem do QR code do PIX |
| @resvg/resvg-js + pngjs | 2.6 / 5.0 | Imagens geradas: banner da loja, captcha, boas-vindas, ícones |
| dotenv | 18 | Leitura do `.env` |
| vitest | 5.0 | Testes (rápidos e com banco) |
| Biome | 2.5 | Estilo e erros comuns (lint) |
| tsx | 4.23 | Rodar TypeScript direto (desenvolvimento e scripts) |
| PM2 | (global) | Manter os processos ligados em produção |

## 8.2 Visão geral

{{diagrama arquitetura-codigo | Camadas do código: as entradas chegam pela camada do Discord, que usa as regras de negócio, que usam o banco.}}

- **Entradas:** o gateway do Discord (comandos, botões, eventos), as tarefas automáticas, os comandos de terminal (`npm run ...`) e o site (HTTP).
- **Camada do Discord** (`src/discord`): traduz cliques e comandos em chamadas às regras e monta as telas.
- **Regras de negócio** (`src/modules`): pedidos, pagamentos, estoque etc. **Não importam o discord.js** (podem ser testadas sem Discord).
- **Banco** (`src/database`): cliente Prisma, transações e opções padrão.

## 8.3 Estrutura de pastas

| Pasta / arquivo | Conteúdo |
|---|---|
| `src/index.ts` | Ponto de entrada dos bots: valida o ambiente, pega a trava de instância, conecta, registra eventos e tarefas |
| `src/config/` | `env.ts` (variáveis validadas com zod) e `constants.ts` (limites e regras fixas) |
| `src/database/client.ts` | Cliente Prisma, `TX_OPTIONS` e criação de clientes para outros *schemas* |
| `src/lib/` | Logs, erros, criptografia (`crypto.ts`), backup, trava de instância, limpeza de dados sensíveis |
| `src/modules/` | Regras de negócio, uma pasta por assunto |
| `src/discord/commands/` | Comandos de barra (`index.ts` escolhe os comandos pelos módulos ligados; `register.ts` registra no servidor) |
| `src/discord/interactions/` | Botões, menus e formulários; `router.ts` encaminha pelo prefixo do identificador |
| `src/discord/ui/` | Telas (funções puras que recebem dados e devolvem componentes) |
| `src/discord/screens/` | Telas que consultam o banco antes de montar |
| `src/discord/events/` | Pronto, entrada em servidor, interações, canal apagado |
| `src/discord/jobs/` | Tarefas automáticas |
| `src/web/` | Site do Kernyx (Mercado Pago) |
| `src/scripts/` | Clientes, backup, registro de comandos, gerador deste manual |
| `prisma/` | `schema.prisma` e as migrações |
| `tests/` | Testes rápidos, com banco (`integration/`) e na API real (`live/`) |
| `site/` | Página de vendas, termos e guia do lojista |
| `docs/` | Guias, diretrizes, auditoria, roteiro de teste e este manual |
| `ecosystem.config.cjs` | Processos do PM2 |
| `clients/` | Configuração de cada cliente (fora do Git: tem tokens) |

## 8.4 Principais módulos

| Módulo | Responsabilidade |
|---|---|
| `orders` | Checkout (`order.service`), confirmação, entrega, recuperação, reembolso e prazos (`payment.service`), máquina de estados (`order-status`) |
| `payments` | BR Code (`pix-code`), chave PIX manual (`pix-key`), escolha da forma de pagamento (`integration`), API do Mercado Pago (`mercadopago`), conta e cobranças (`provider.service`) |
| `stock` | Reserva, consumo, devolução e chaves |
| `cart`, `coupons`, `products`, `categories` | Catálogo e carrinho |
| `roles` | Cargos vendidos com prazo (`role_grants`) |
| `licenses`, `tenants` | Licenças, lista de clientes, sinal de vida, resumo de cada cliente |
| `activations` | Ativação dos planos da loja oficial (prazo de 72 horas) |
| `tickets`, `reviews`, `giveaways`, `customers`, `users` | Atendimento, avaliações, sorteios, ficha e bloqueio |
| `security`, `moderation` | Captcha, verificação, automod, cópia do servidor, histórico de moderação |
| `settings` | Configurações em chave/valor, validadas por campo (um valor corrompido volta ao padrão) |
| `audit` | Registro central de eventos (banco + log + canal de logs) |
| `stats` | Painel e planilha |

## 8.5 Fluxos de dados

### Uma interação (clique ou comando)

1. O evento `InteractionCreate` chega. Cliques repetidos em menos de 0,6 segundo são ignorados.
2. Comandos vão para `commandMap`; botões, menus e formulários vão para o `router`, que separa o identificador (`area:acao:argumentos`). Ações da equipe nunca funcionam na mensagem privada.
3. O manipulador confere a permissão (`requireAdmin` / `requireStaff`) e chama `openView`, que confirma o clique em até 3 segundos (editando a mensagem quando ela é só de quem clicou, ou abrindo uma resposta só para quem clicou).
4. A regra de negócio roda (com transação quando mexe em dinheiro, estoque ou situação).
5. O evento é registrado (`audit`): banco, log e, para os tipos relevantes, uma mensagem no canal de logs.
6. A tela é montada e mostrada.

Erros esperados (`ValidationError`, `BusinessRuleError`, `PermissionError`, `NotFoundError`) mostram a mensagem amigável. Qualquer outro erro mostra "Algo deu errado" com um **código** (o mesmo que vai para o log e para o registro de eventos), para o suporte achar o problema.

### Pagamento e entrega

`checkoutCart` (transação: valida, cria o pedido, reserva estoque, conta o cupom) → PIX → `claimPayment` (atualização condicional `PENDING → WAITING_PAYMENT`) → `confirmPayment` (transação: `WAITING_PAYMENT → PAID`, `finalizePaidOrder`: consome as reservas, copia a entrega, dá os cargos, abre a ativação do plano, marca entregue se tudo for automático) → `deliverToCustomer` (DM, canal de compra, cargo de cliente, avaliação, aviso de ativação).

### Mercado Pago

Site → grava o aviso → `NOTIFY kernyx_payments` → o bot da loja (que faz `LISTEN`) consulta a API → `confirmProviderPayment` (atualização condicional) → entrega. Detalhes no capítulo 5.

### Licenças e monitor (central)

O registro de clientes (`tenant-registry`) lê `clients/<id>/cliente.json` e o `.env` de cada cliente e abre uma conexão para o *schema* dele. A cada 5 minutos, a central grava a licença em cada *schema* e lê o **sinal de vida** (`heartbeat:<id do bot>`, gravado por todo bot a cada minuto).

## 8.6 Banco de dados

{{diagrama banco | Principais tabelas e relações. A lista completa, coluna por coluna, está no Apêndice A.}}

- **Um *schema* por loja:** `public` (Kernyx) e `cliente_<id>`, todos com as mesmas tabelas. O `DATABASE_URL` de cada processo aponta para o *schema* dele (`?schema=...`).
- **Dinheiro em centavos** (inteiros). Datas em UTC.
- **Atualizações condicionais:** mudar a situação de um pedido usa `updateMany` com a situação de origem no filtro. Se outra operação chegou antes, nada muda e o usuário recebe uma mensagem clara.
- **Cópias na venda:** `order_items` guarda nome, preço, tipo de entrega, conteúdo, arquivo e cargo do momento da compra.
- **Migrações** em `prisma/migrations`, aplicadas com `npm run db:deploy` (e `npm run cliente -- atualizar` para os clientes). As da produção são só aditivas.
- **Testes com banco** usam o *schema* `loja_test`, que é apagado entre os testes (o código se recusa a limpar qualquer outro *schema*).

## 8.7 APIs e integrações externas

| Integração | Uso |
|---|---|
| Discord (gateway e REST) | Tudo o que os bots fazem. O Kex usa só a intenção básica (servidores); a Nyx usa também moderação e, se ligadas no Developer Portal, membros e conteúdo das mensagens. O texto no histórico dos tickets depende da Message Content Intent ligada no aplicativo do Kex |
| Mercado Pago | OAuth (`auth.mercadopago.com`, `POST /oauth/token`), conta (`/users/me`), cobranças (`POST /v1/orders`, `GET /v1/orders/{id}`, cancelar, reembolsar) |
| Site do Kernyx | `GET /saude` (monitor externo), `GET /mp/conectar`, `GET /mp/retorno`, `POST /mp/webhook` |
| PostgreSQL `LISTEN/NOTIFY` | Avisos do site para os bots (canal `kernyx_payments`) |
| Webhook do Discord | Cópia criptografada dos backups para um canal privado (`BACKUP_WEBHOOK_URL`) |

O site escuta só em `127.0.0.1` (o HTTPS fica num proxy como o Caddy), responde com cabeçalhos de segurança (CSP restritiva, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, `no-store`), limita o tamanho do corpo (64 KB) e a frequência (30 páginas e 600 avisos por minuto por endereço).

## 8.8 Autenticação e controle de acesso

| Quem | Como é autenticado |
|---|---|
| Bots no Discord | Token de cada aplicativo (no `.env`) |
| Pessoas no Discord | O Discord identifica quem clicou; o bot confere cargos e permissões a cada ação |
| Loja no Mercado Pago | OAuth com PKCE; acessos criptografados |
| Link de conexão | Assinado com HMAC (chave derivada da `SECRET_KEY`), vale 15 minutos |
| Avisos do Mercado Pago | Assinatura HMAC-SHA256 com `MP_WEBHOOK_SECRET` |
| Terminal | Quem tem acesso à hospedagem |

Níveis no Discord: administrador da loja (Administrador ou cargo de admin), equipe (+ cargo de suporte), cliente. A Nyx usa as permissões nativas do Discord para cada ação de moderação. Os comandos de administração também ficam escondidos para quem não tem permissão, mas o que vale é a conferência no servidor.

## 8.9 Eventos e tarefas

Eventos do Discord tratados: pronto (presença, registro de comandos se a lista mudou), entrada em servidor (sai de servidores não autorizados; no servidor da loja, registra os comandos e manda os primeiros passos ao dono), interações, canal apagado (limpa registros de canais de compra e tickets), membros entrando e saindo, mensagens (anti-spam, registro), registro de auditoria (proteção contra nuke).

{{gerado tarefas}}

## 8.10 Tratamento de erros

- **Erros esperados** viram mensagens amigáveis em português.
- **Erros inesperados** viram um código (mostrado ao usuário, gravado no log e no registro de eventos).
- **Cliques expirados** (ex.: duas cópias do bot) são ignorados com um aviso no log; a trava de instância impede duas cópias.
- **Falhas em tarefas automáticas** são registradas e a tarefa roda de novo no próximo ciclo; uma tarefa nunca roda duas vezes ao mesmo tempo.
- **Falhas no registro de eventos** nunca interrompem a operação principal.
- **Processo:** `unhandledRejection` e `uncaughtException` são registrados; `SIGINT`/`SIGTERM` desligam com calma (fecham conexões e a trava).

## 8.11 Deploy e hospedagem

As permissões pedidas nos convites dos bots estão no Apêndice A.

- **Produção:** `npm ci`, `npm run db:deploy`, `npm run build` e `pm2 start ecosystem.config.cjs` (os comandos se registram sozinhos ao ligar).
- **Processos do PM2:** `loja-bot` (Kex da central), `nyx` (Nyx da central), `kernyx-web` (site, quando há `PUBLIC_URL`), `loja-<id>` e `nyx-<id>` (cada cliente ativo). Cada processo reinicia se cair, com 5 segundos de espera, e se passar de 400 MB de memória (site: 200 MB).
- **Memória:** cada bot usa em torno de 150 MB. Um cliente com Kex e Nyx ocupa uns 300 MB; uma VPS de 4 GB atende cerca de 10 clientes completos, além do PostgreSQL.
- **Logs:** JSON em produção (`NODE_ENV=production`). Recomendado: `pm2-logrotate` para os arquivos não crescerem sem limite.
- **Relógio:** sincronizado (NTP), por causa dos prazos.
- **HTTPS:** só necessário para o site do Mercado Pago (proxy como o Caddy na frente de `127.0.0.1:WEB_PORT`).

## 8.12 Manutenção

| Tarefa | Como |
|---|---|
| Conferir tudo antes de publicar | `npm run check` (tipos, estilo e todos os testes) e `npm run ui:check` (telas na API real) |
| Atualizar | Backup, `git pull`, `npm ci`, `npm run db:deploy`, `npm run build`, `npm run cliente -- atualizar`, `pm2 reload ecosystem.config.cjs` |
| Nova tabela ou coluna | Migração aditiva + incluir na limpeza dos testes |
| Nova tela | Incluir em `tests/fixtures/ui-samples.ts` (o teste de limites e o `ui:check` usam) |
| Novo comando | Documentar no capítulo 3 deste manual (o gerador exige) |
| Trocar um token | `npm run cliente -- token` e `pm2 restart` |
| Gerar o manual | `npm run manual` |

As regras completas para quem mexe no código estão nas diretrizes técnicas (`docs/diretrizes/11-diretrizes-tecnicas.md`).
