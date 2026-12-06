// Ações da loja (POST /loja/:loja/acao): viram comandos na fila, executados pelo bot da loja com os mesmos
// serviços dos botões do Discord. Antes de gravar: acesso conferido NA HORA no Discord, loja que aceita
// ações (não vencida nem suspensa), nível da ação (equipe × admin), dados válidos, o item existe NESTA loja
// e ninguém decide o próprio pedido. O bot confere tudo de novo ao executar.
import { sha256 } from "../../lib/crypto.js";
import { NotFoundError } from "../../lib/errors.js";
import { COMMANDS, type CommandType, isCommandType, parseCommandPayload } from "../../modules/dashboard-commands/command-types.js";
import { enqueueCommand, getCommand, notifyCommand, schemaOfUrl } from "../../modules/dashboard-commands/command.service.js";
import { getOrderById } from "../../modules/orders/order.service.js";
import { isAutomaticPayment } from "../../modules/orders/payment.service.js";
import { readSettings } from "../../modules/settings/settings.service.js";
import { safeReturnTo } from "../auth/oauth.js";
import { forbidden, type LoggedContext, notFound, PainelError, type StoreContext } from "../context.js";
import { redirect, send } from "../respond.js";
import { commandBody } from "../views/commands.js";
import { layout } from "../views/layout.js";
import { findTenant } from "../../modules/tenants/tenant-registry.js";
import { painelMessage } from "../labels.js";
import { payloadFromForm } from "./action-forms.js";
import { isOperator } from "./central.js";
import { loadStore, storeFrame } from "./store-guard.js";

const REQUEST_KEY = /^[A-Za-z0-9_-]{8,64}$/;

/** O item citado existe nesta loja? (um id de outra loja simplesmente não existe aqui → 404) */
async function assertBelongsToStore(store: StoreContext, payload: Record<string, unknown>): Promise<void> {
  const db = store.store.db;
  const checks: Promise<unknown>[] = [];
  const select = { id: true } as const;
  if (typeof payload.ticketId === "string") checks.push(db.ticket.findUniqueOrThrow({ where: { id: payload.ticketId }, select }));
  if (typeof payload.reviewId === "string") checks.push(db.review.findUniqueOrThrow({ where: { id: payload.reviewId }, select }));
  if (typeof payload.discordId === "string") checks.push(db.user.findUniqueOrThrow({ where: { discordId: payload.discordId }, select }));
  if (typeof payload.productId === "string") checks.push(db.product.findFirstOrThrow({ where: { id: payload.productId, archivedAt: null }, select }));
  if (typeof payload.categoryId === "string") checks.push(db.category.findUniqueOrThrow({ where: { id: payload.categoryId }, select }));
  if (typeof payload.couponId === "string") checks.push(db.coupon.findUniqueOrThrow({ where: { id: payload.couponId }, select }));
  if (typeof payload.tenantId === "string") {
    const tenant = findTenant(payload.tenantId);
    if (!tenant || tenant.id === "kernyx") throw notFound();
  }
  if (store.store.central && typeof payload.orderId === "string" && typeof payload.stage === "string") {
    checks.push(db.planActivation.findUniqueOrThrow({ where: { orderId: payload.orderId }, select }));
  }
  if (Array.isArray(payload.variantIds) && payload.variantIds.length > 0) {
    const wanted = payload.variantIds as string[];
    checks.push(
      db.product.count({ where: { id: { in: wanted }, archivedAt: null } }).then((found) => {
        if (found !== new Set(wanted).size) throw notFound();
      }),
    );
  }
  try {
    await Promise.all(checks);
  } catch {
    throw notFound();
  }
}

/** Configurações de canal/cargo: só vai para o bot o que mudou (o resto nem é conferido de novo). */
const SETTING_REFS: Partial<Record<CommandType, string[]>> = {
  "settings.channels": ["storeChannelId", "logChannelId", "reviewsChannelId"],
  "settings.roles": ["adminRoleId", "supportRoleId", "customerRoleId"],
  "settings.tickets": ["ticketCategoryId", "ticketInactivityHours"],
  "settings.carts": ["cartCategoryId", "orderCategoryId"],
  "security.settings": [
    "verifyMinAccountDays",
    "verifyRaidLimit",
    "welcomeChannelId",
    "welcomeGeneralChannelId",
    "welcomeLeave",
    "welcomeMessage",
    "serverLogChannelId",
    "antinukeEnabled",
    "antinukeLimit",
    "automodEnabled",
    "automodLinks",
    "automodScam",
    "automodSpam",
    "automodMentionLimit",
    "automodTimeoutMinutes",
    "modWarnLimit",
  ],
};

async function onlyChangedSettings(store: StoreContext, type: CommandType, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const keys = SETTING_REFS[type];
  if (!keys) return payload;
  const current = (await readSettings(store.store.db)) as unknown as Record<string, unknown>;
  const changed = Object.fromEntries(Object.entries(payload).filter(([key, value]) => value !== undefined && !(keys.includes(key) && current[key] === value)));
  if (Object.keys(changed).length === 0) throw new PainelError(400, "Nada mudou", "Os valores escolhidos já eram os atuais.");
  return changed;
}

export async function storeAction(ctx: LoggedContext, storeId: string): Promise<void> {
  try {
    await submitAction(ctx, storeId);
  } catch (err) {
    // Recusa do painel (nada mudou, confira os dados, sem permissão...): o aviso tem "Voltar" para a tela da ação.
    if (err instanceof PainelError && !err.back) err.back = safeReturnTo(ctx.form?.get("voltar"));
    throw err;
  }
}

async function submitAction(ctx: LoggedContext, storeId: string): Promise<void> {
  const form = ctx.form ?? new URLSearchParams();
  const type = form.get("tipo") ?? "";
  if (!isCommandType(type)) {
    throw new PainelError(400, "Ação desconhecida", `O painel não conhece a ação "${type.slice(0, 40)}". Recarregue a página.`);
  }
  const definition = COMMANDS[type];
  // Na hora: quem perdeu o cargo há pouco já não passa (sem o cache de 5 minutos).
  const store = await loadStore(ctx, storeId, { fresh: true, write: true, needed: definition.level });
  if (!store.store.modules.includes(definition.module)) throw notFound();
  // Ações da central do Kernyx: só no painel da central e só para quem opera (para os outros, nem existem).
  if ((definition as { central?: boolean }).central && (!store.store.central || !isOperator(ctx))) throw notFound();

  const requestKey = form.get("chave") ?? "";
  if (!REQUEST_KEY.test(requestKey)) throw new PainelError(400, "Formulário antigo", "Recarregue a página e tente de novo.");
  const parsed = parseCommandPayload(type, payloadFromForm(type, form));
  if (!parsed.ok) throw new PainelError(400, "Confira os dados", parsed.message);
  const payload = await onlyChangedSettings(store, type, parsed.payload as Record<string, unknown>);

  if (definition.decision || typeof payload.orderId === "string") {
    const order = await getOrderById(payload.orderId as string, store.store.db).catch((err: unknown) => {
      if (err instanceof NotFoundError) throw notFound();
      throw err;
    });
    if (definition.decision) {
      if (order.user.discordId === ctx.session.discordUserId && store.level !== "admin") {
        throw forbidden("Este pedido é seu: peça para outra pessoa da equipe decidir.");
      }
      if (definition.decision.money && isAutomaticPayment(order) && store.level !== "admin") {
        throw forbidden("Reembolso e recuperação de pedido do Mercado Pago são só para administradores.");
      }
    }
  }
  await assertBelongsToStore(store, payload);

  const { command, created } = await enqueueCommand(
    {
      type,
      payload: payload as never,
      requestedBy: ctx.session.discordUserId,
      // Clique duplo (mesmos dados) = o mesmo comando; voltar e mudar um valor = um comando novo.
      requestKey: `${ctx.session.discordUserId}:${requestKey}:${sha256(JSON.stringify(payload)).slice(0, 16)}`,
    },
    store.store.db,
    ctx.now,
  );
  if (created) await notifyCommand(store.store.id, command.id, schemaOfUrl(store.store.tenant.databaseUrl), store.store.db);
  const back = safeReturnTo(form.get("voltar"));
  redirect(ctx.res, `/loja/${storeId}/comando/${command.id}${back ? `?voltar=${encodeURIComponent(back)}` : ""}`);
}

/** Situação de um comando: página (sem JS) ou JSON (o JS da página acompanha até o bot terminar). */
export async function commandStatus(ctx: LoggedContext, storeId: string, commandId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const command = await getCommand(commandId, store.store.db);
  // Só quem pediu (ou um admin da loja) acompanha.
  if (!command || (command.requestedBy !== ctx.session.discordUserId && store.level !== "admin")) throw notFound();
  const label = isCommandType(command.type) ? COMMANDS[command.type].label : command.type;
  const message = command.message ? painelMessage(command.message) : null;
  const result = (command.status === "DONE" && command.result && typeof command.result === "object" ? command.result : {}) as Record<string, unknown>;
  const linkKind = isCommandType(command.type) ? (COMMANDS[command.type] as { link?: LinkKind }).link : undefined;
  // Link pessoal (conectar o Mercado Pago leva quem pediu no token): só quem pediu vê.
  const link = linkKind === "mp-connect" && command.requestedBy !== ctx.session.discordUserId ? null : linkOf(result.link, linkKind);
  // Produto criado: a próxima página é a dele (para completar a entrega e o estoque).
  const next = typeof result.productId === "string" && /^[a-z0-9]{8,40}$/.test(result.productId) ? `/loja/${storeId}/produto/${result.productId}` : null;
  const back = next ?? safeReturnTo(ctx.url.searchParams.get("voltar")) ?? `/loja/${storeId}`;
  if ((ctx.req.headers.accept ?? "").includes("application/json")) {
    send(ctx.res, 200, JSON.stringify({ status: command.status, message, label, link, next }), "application/json; charset=utf-8");
    return;
  }
  const botOnline = store.status.bots.some((b) => b.online && (COMMANDS[command.type as keyof typeof COMMANDS]?.module === "seguranca" ? b.product === "nyx" : b.product === "kex"));
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · ${label}`,
      ...storeFrame(store, ""),
      body: commandBody({ storeId, command: { ...command, message }, label, back, botOnline, link }),
    }),
  );
}

type LinkKind = "discord" | "mp-connect";

/**
 * Link devolvido pelo bot, só do tipo que o comando declara: "discord" = mensagem num canal do Discord;
 * "mp-connect" = a página /mp/conectar do site do Kernyx. Sempre https; qualquer outra coisa não aparece.
 */
export function linkOf(value: unknown, kind: LinkKind | undefined): { href: string; label: string } | null {
  if (!kind || !value || typeof value !== "object") return null;
  const { href, label } = value as { href?: unknown; label?: unknown };
  if (typeof href !== "string" || typeof label !== "string") return null;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const allowed =
    kind === "discord"
      ? ["discord.com", "ptb.discord.com", "canary.discord.com"].includes(url.hostname) && /^\/channels\/\d{17,20}\/\d{17,20}(\/\d{17,20})?$/.test(url.pathname)
      : url.pathname === "/mp/conectar" && url.searchParams.has("t");
  return allowed ? { href: url.toString(), label: label.slice(0, 60) } : null;
}
