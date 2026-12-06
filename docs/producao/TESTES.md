# Testes executados e resultados

Todos os números abaixo vêm de execuções reais nesta rodada (14/10/2026). Nada aqui foi estimado.

## 1. Resultado final

| Verificação | Comando | Resultado |
|---|---|---|
| Suíte completa | `TEST_SCHEMA=loja_test_main npx vitest run` | **552 de 552 testes passaram**, 55 arquivos (14/10, numa cópia limpa do projeto sem `.env` e com fuso UTC, como no GitHub) |
| Tipos | `npx tsc --noEmit -p tsconfig.json` | sem erros |
| Estilo/riscos | `npx biome lint` | sem achados (inclui promessas sem tratamento) |
| Build | `npm run build` | ok (`noEmitOnError` ligado) |
| Telas na API real do Discord | `npm run ui:check` | **231 de 231 telas aceitas** (de novo depois das correções) |
| Ponta a ponta (Discord simulado) | `tests/integration/all-features.test.ts` | **5.050 ações, 137 comandos/botões diferentes, 0 problemas** (3 rodadas + situações especiais) |
| Restauração de backup | `npm run backup:ensaio` | **2 ensaios: 31 tabelas e 202 linhas iguais** no banco descartável (apagado no fim) |
| Dependências | `npm audit` | 0 vulnerabilidades |
| Repetição | suíte completa 3× em 11/10 e 5× em 14/10 (uma pelo revisor independente) | verdes no PC; **o CI do GitHub falhou em 14/10** (4 testes: 3 de backup por `pg_dump` mais antigo que o banco e 1 de checkout simultâneo que só se cruzou lá) — corrigidos em `6802a78` e `4d46d11` |

## 2. O que cada tipo de teste cobre

| Tipo | Onde | Quantos arquivos | Exemplos |
|---|---|---|---|
| Unitários (sem banco) | `tests/*.test.ts` | 26 | dinheiro, PIX (BR Code e chave), cupons, datas, captcha, telas no limite do Discord, ícones, log sem conteúdo vendido, configuração que falha fechada, agenda das rotinas, assinatura do Mercado Pago |
| Integração (banco real, schema de teste) | `tests/integration/*.test.ts` | 23 | pedidos, estoque concorrente, pagamentos manuais e automáticos, reembolsos, cargos com prazo, ativações, licenças, lojas de clientes, site (OAuth e webhook), backups |
| Ponta a ponta | `all-features.test.ts`, `client-store.test.ts` | 2 | o bot de verdade num Discord simulado: todos os comandos com cada escolha, todos os botões, menus e formulários (dados certos e errados), dono e comprador, rotinas com "máquina do tempo", ataque ao servidor com restauração, Mercado Pago simulado; bot no servidor de um cliente com licença em dia/suspensa/vencida/renovada |
| Segurança e permissões | `staff-own-order`, `sensitive-roles`, `dm-checkout`, `coupon-guard`, `web`, `logger-redaction`, `env-tenant` | — | equipe não decide o próprio pedido; cargos reservados; DM sem membro; cupom sem enumeração; assinatura/replay do webhook; log sem segredo; nunca virar central por engano |
| Concorrência | `orders`, `automatic-payments`, `coupon-guard`, `atomicity` | — | última unidade disputada; cupom no limite; dois cliques em Confirmar; aviso do Mercado Pago no meio do reembolso; dois bots gravando a mesma lista |
| Recuperação de falhas | `discord-outages`, `automatic-payments`, `atomicity`, `health` | — | Discord respondendo 500 (nada é esquecido); Mercado Pago fora do ar; falha no meio do sorteio; bot desconectado sem sinal de vida |
| Instalação e servidor novo | `client-store`, `launch-ux`, `commands` | — | bot entra no servidor (comandos + primeiros passos), `/config instalar` com categoria pronta, registro de comandos |
| Pagamentos simulados | `automatic-payments` + `tests/fixtures/fake-mercadopago.ts` | — | cobrança, pago, expirado, pago depois de expirar, valor divergente, conta de outra loja, revogação, troca de conta, reembolso recusado |

## 3. Regressões criadas nesta rodada (cada uma falhou antes da correção)

| Teste | Falhava porque | Passou depois de |
|---|---|---|
| `discord-outages.test.ts` (12) | carrinho/ticket/painel esquecidos ou duplicados e VIP vencido "tirado" sem tirar quando o Discord dava 500; VIP perdido ao sair e voltar | `9a2fe1f`, `6b19af5` |
| `logger-redaction.test.ts` (2) | chave e arquivo vendidos e token da URL apareciam no log | `8932c41` |
| `staff-own-order.test.ts` (5) | atendente aprovava/recusava/recuperava/reembolsava o próprio pedido | `94f974d` |
| `sensitive-roles.test.ts` (3) | cargo de suporte e de verificado podiam ser vendidos | `9d6bdad` |
| `env-tenant.test.ts` (4) | sem `TENANT_ID`, o bot virava central | `3581201` |
| `health.test.ts` (3) | sinal de vida com o bot desconectado; `/saude` 200 com bot parado | `2848ff7` |
| `backup-args.test.ts` (4) | backup da central incluía testes e clientes; lia arquivo enorme | `d8ccd16` |
| `atomicity.test.ts` (2) | sorteio encerrado sem ganhadores; lista de bots perdia um ID | `f4fcfb4` |
| `automatic-payments.test.ts` (+2) | reembolso dava erro com o aviso chegando no meio; aviso não assinado revogava conta | `f4fcfb4`, `f788002` |
| `coupon-guard.test.ts` (4) | cupom revelava se existia; chute ilimitado (o teste de checkout duplo já passava) | `628fdec` |
| `jobs-scheduler.test.ts` (2) | rotina travada sumia em silêncio; sem como parar as rotinas | `b963ac5` |
| `mercadopago.test.ts` (+1) | aviso assinado há muito tempo era aceito | `f788002` |
| `dm-checkout.test.ts` (2) | quem saiu do servidor comprava pela DM | `fd81840` |
| `launch-ux.test.ts` (5) | sem categoria inicial; textos com "na hora", "Falhou" e Developer Portal | `478e935` |
| `store-watch.test.ts` (+5 casos) | rifas, apostas, caixas misteriosas, vape e +18 não viravam sinal | `adafdb8` |
| `error-messages.test.ts` (2) | erro técnico cru para o admin (backup, resumo de erro) | `5c19d0e` |
| `dm-reminder.test.ts` (1) | lembrete de pagamento no privado sem botão | `a2bdbc6` |
| `ticket-spam.test.ts` (2) | abrir e fechar ticket sem parar marcava a equipe toda vez | `7ad0c47` |
| `product-stock-mode.test.ts` (3) | entrega por chave com outro estoque dava erro e perdia o formulário; nomes com jargão | `ada0999` |
| `health.test.ts` (+1, 1 refeito) | **revisão:** o teste antigo simulava um estado que o discord.js nunca produz; com a shard caída o bot ainda dava sinal de vida; registro de app antigo deixava `/saude` em 503 | `eca0937`, `f182533` |
| `discord-outages.test.ts` (+3) | **revisão:** cargo tirado pela equipe voltava depois de a pessoa voltar com o cargo; sem acesso ao canal ninguém era avisado | `eca0937`, `f182533` |
| `atomicity.test.ts` (+1), `logger-redaction.test.ts` (+1) | **revisão:** lista de bots com 11+ IDs virava vazia; `Promise.reject(null)` derrubava o log | `eca0937` |
| `launch-ux.test.ts` (+1) | **revisão:** `/config instalar` com o Discord falhando criava canais repetidos | `f182533` |
| `order-channel.test.ts` (6) | o pagamento ficava no canal do carrinho (canal do pedido, categoria de reserva, falha ao criar o canal, avisos e fechamento depois da entrega, pedido cancelado, `/fechar`) | `a6e798e` |
| `close-command.test.ts` (+4) | fechar sem compra dizia "Valeu pela compra!"; ticket sem o cliente escrever dizia "Valeu pelo contato!" | `1fc3efa` |
| `close-command.test.ts` (6) | `/fechar` não existia (carrinho do cliente, sem registro, de outra pessoa, ticket com confirmação, ticket de outra pessoa, fora de carrinho/ticket) | `1b94c75` |
| `checkout-race.test.ts` (1) | dois "Confirmar" ao mesmo tempo criavam 2 pedidos do mesmo carrinho (só aparecia no CI do GitHub; o teste agora força o cruzamento) | `6802a78` |
| `error-messages.test.ts` (+1) | `pg_dump` mais antigo que o banco aparecia como erro genérico | `4d46d11` |
| `orphan-cart-channel.test.ts` (3) | canal de carrinho sem registro: "Fechar agora" respondia "já está fechando" e nada fechava; a conferência periódica não o via | `a3f6c2e` |

## 4. Conferências ao vivo (bot real, só leitura)

| Conferência | Resultado (14/10) |
|---|---|
| Comandos registrados × código (Kex e Nyx) | iguais; a central tem `/config licencas` e `/config clientes` |
| Botões das 23 mensagens dos bots no servidor | 62 de 62 com função e apontando para coisas que existem (11/10) |
| Canais, cargos e permissões configurados | em ordem (11/10) |
| Sinal de vida | Kex e Nyx dando sinal (religados às 07:15) |
| Site `kernyxbot.com.br` | 200 |
| Convite permanente | válido |

## 5. O que não pôde ser testado (pendente)

| O quê | Por quê | Como fazer |
|---|---|---|
| Cadastro de cliente com bot e servidor **reais** | precisa de um app "Kex Teste" que só o dono cria | teste guiado com um bot e um servidor de teste |
| Mercado Pago com a **API real** | pagamento real não autorizado; o dono pediu para deixar como está | conta de teste do Mercado Pago + site com HTTPS |
| Desligamento seguro no PM2, pool de conexões e cache do Discord sob carga | precisam da VPS | `pm2 reload` com uma compra em andamento; `pm2 monit` |
| Restauração na VPS e de um cliente | não havia VPS nem loja de cliente no banco (a da central foi ensaiada) | `npm run backup:ensaio` na VPS; `ENV_FILE=clients/<id>/.env npm run backup:ensaio` |
| Desempenho com muitos clientes | sem ambiente | medir na VPS (`pm2 monit`, `pg_stat_activity`) |
| Revisão jurídica e contábil | depende de profissional | advogado e contador |
