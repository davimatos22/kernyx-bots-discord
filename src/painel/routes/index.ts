// Rotas do painel. Cada rota de loja confere o acesso antes de ler qualquer coisa (store-guard.ts).
import { type PainelContext, notFound } from "../context.js";
import { commandStatus, storeAction } from "./actions.js";
import { home, login, LoginRedirect, loginReturn, logout, logoutEverywhere, requireLogin } from "./auth.js";
import { centralActivations, centralHealth, centralHome, centralStore } from "./central.js";
import { categoriesPage, couponsPage, productDetail, productsPage, stockPage, stockReveal } from "./catalog.js";
import { orderDetail, ordersCsvDownload, ordersPage } from "./orders.js";
import { customerPage, customersPage, reviewsPage, ticketPage, ticketsPage } from "./people.js";
import { auditPage, giveawaysPage } from "./records.js";
import { securityPage } from "./security.js";
import { settingsPage } from "./settings.js";
import { overview, storeList } from "./stores.js";

type Handler = (ctx: PainelContext, params: string[]) => Promise<void>;
interface Route {
  method: "GET" | "POST";
  pattern: RegExp;
  handler: Handler;
}

const STORE = "([a-z0-9][a-z0-9-]{1,28}[a-z0-9])";
/** Ids internos (cuid) e IDs do Discord: só letras e números, sem caminhos. */
const ID = "([a-z0-9]{8,40})";
const SNOWFLAKE = "(\\d{17,20})";
const store = (path: string) => new RegExp(`^/loja/${STORE}${path}$`);
const logged = (fn: (ctx: ReturnType<typeof requireLogin>, params: string[]) => Promise<void>): Handler => (ctx, params) => fn(requireLogin(ctx), params);

const ROUTES: Route[] = [
  { method: "GET", pattern: /^\/$/, handler: (ctx) => home(ctx) },
  { method: "GET", pattern: /^\/entrar$/, handler: (ctx) => login(ctx) },
  { method: "GET", pattern: /^\/entrar\/retorno$/, handler: (ctx) => loginReturn(ctx) },
  { method: "POST", pattern: /^\/sair$/, handler: logged((ctx) => logout(ctx)) },
  { method: "POST", pattern: /^\/sair\/todos$/, handler: logged((ctx) => logoutEverywhere(ctx)) },
  { method: "GET", pattern: /^\/lojas$/, handler: logged((ctx) => storeList(ctx)) },
  // Central do Kernyx (só operadores; para os outros, 404).
  { method: "GET", pattern: /^\/central$/, handler: logged((ctx) => centralHome(ctx)) },
  { method: "GET", pattern: new RegExp(`^/central/loja/${STORE}$`), handler: logged((ctx, [id]) => centralStore(ctx, id!)) },
  { method: "GET", pattern: /^\/central\/ativacoes$/, handler: logged((ctx) => centralActivations(ctx)) },
  { method: "GET", pattern: /^\/central\/saude$/, handler: logged((ctx) => centralHealth(ctx)) },
  { method: "GET", pattern: new RegExp(`^/loja/${STORE}$`), handler: logged((ctx, [id]) => overview(ctx, id!)) },
  { method: "GET", pattern: store("/pedidos"), handler: logged((ctx, [id]) => ordersPage(ctx, id!)) },
  { method: "GET", pattern: store("/pedidos\\.csv"), handler: logged((ctx, [id]) => ordersCsvDownload(ctx, id!)) },
  { method: "GET", pattern: store(`/pedido/${ID}`), handler: logged((ctx, [id, order]) => orderDetail(ctx, id!, order!)) },
  { method: "GET", pattern: store("/produtos"), handler: logged((ctx, [id]) => productsPage(ctx, id!)) },
  { method: "GET", pattern: store("/categorias"), handler: logged((ctx, [id]) => categoriesPage(ctx, id!)) },
  { method: "GET", pattern: store("/configuracoes"), handler: logged((ctx, [id]) => settingsPage(ctx, id!)) },
  { method: "GET", pattern: store("/seguranca"), handler: logged((ctx, [id]) => securityPage(ctx, id!)) },
  { method: "GET", pattern: store(`/produto/${ID}`), handler: logged((ctx, [id, product]) => productDetail(ctx, id!, product!)) },
  { method: "GET", pattern: store(`/estoque/${ID}`), handler: logged((ctx, [id, product]) => stockPage(ctx, id!, product!)) },
  { method: "POST", pattern: store(`/estoque/${ID}/mostrar`), handler: logged((ctx, [id, product]) => stockReveal(ctx, id!, product!)) },
  { method: "GET", pattern: store("/cupons"), handler: logged((ctx, [id]) => couponsPage(ctx, id!)) },
  { method: "GET", pattern: store("/clientes"), handler: logged((ctx, [id]) => customersPage(ctx, id!)) },
  { method: "GET", pattern: store(`/cliente/${SNOWFLAKE}`), handler: logged((ctx, [id, user]) => customerPage(ctx, id!, user!)) },
  { method: "GET", pattern: store("/avaliacoes"), handler: logged((ctx, [id]) => reviewsPage(ctx, id!)) },
  { method: "GET", pattern: store("/tickets"), handler: logged((ctx, [id]) => ticketsPage(ctx, id!)) },
  { method: "GET", pattern: store(`/ticket/${ID}`), handler: logged((ctx, [id, ticket]) => ticketPage(ctx, id!, ticket!)) },
  { method: "GET", pattern: store("/registro"), handler: logged((ctx, [id]) => auditPage(ctx, id!)) },
  { method: "GET", pattern: store("/sorteios"), handler: logged((ctx, [id]) => giveawaysPage(ctx, id!)) },
  { method: "POST", pattern: store("/acao"), handler: logged((ctx, [id]) => storeAction(ctx, id!)) },
  // Formulários com arquivo (foto, arquivo de entrega, chaves): o mesmo, com um corpo maior.
  { method: "POST", pattern: store("/acao/envio"), handler: logged((ctx, [id]) => storeAction(ctx, id!)) },
  { method: "GET", pattern: store(`/comando/${ID}`), handler: logged((ctx, [id, command]) => commandStatus(ctx, id!, command!)) },
];

export async function routeRequest(ctx: PainelContext): Promise<void> {
  for (const route of ROUTES) {
    if (route.method !== ctx.req.method) continue;
    const match = route.pattern.exec(ctx.url.pathname);
    if (!match) continue;
    try {
      await route.handler(ctx, match.slice(1));
    } catch (err) {
      if (err instanceof LoginRedirect) return;
      throw err;
    }
    return;
  }
  throw notFound();
}
