// Executor da fila do painel web, dentro do bot de cada loja. O painel grava o comando e avisa por
// pg_notify("kernyx_dashboard"); este bot pega os da PRÓPRIA loja (TENANT_ID) e do próprio módulo (Kex ou
// Nyx), reserva (só um executa), CONFERE DE NOVO a permissão de quem pediu com o membro no servidor e
// executa a mesma ação dos botões do Discord. A cada 15 s confere a fila (aviso perdido) e vence os velhos.
import type { Client } from "discord.js";
import pg from "pg";
import { MAX_DELIVERY_FILE_BYTES } from "../config/constants.js";
import { env, hasModule, isCentral } from "../config/env.js";
import { Prisma } from "../generated/prisma/client.js";
import { BusinessRuleError, isAppError, PermissionError, ValidationError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import { setActivationNote } from "../modules/activations/activation.service.js";
import { createCategory, deleteCategory, updateCategory } from "../modules/categories/category.service.js";
import { describeCoupon } from "../modules/coupons/coupon.rules.js";
import { createCoupon, deleteCoupon, setCouponActive } from "../modules/coupons/coupon.service.js";
import {
  COMMANDS,
  type CommandPayload,
  type CommandType,
  isCommandType,
  MAX_PANEL_PHOTO_BYTES,
  parseCommandPayload,
  redactPayload,
} from "../modules/dashboard-commands/command-types.js";
import {
  claimCommand,
  DASHBOARD_NOTICE_CHANNEL,
  expireCommands,
  finishCommand,
  getCommand,
  listPendingCommandIds,
  schemaOfUrl,
} from "../modules/dashboard-commands/command.service.js";
import { getOrderById } from "../modules/orders/order.service.js";
import { isAutomaticPayment } from "../modules/orders/payment.service.js";
import { paymentsReady } from "../modules/payments/integration.js";
import { setPaymentMode } from "../modules/payments/provider.service.js";
import {
  archiveProduct,
  createProduct,
  getProductOrThrow,
  saveProductFile,
  setDeliveryContent,
  setProductActive,
  setProductDescription,
  setProductPromo,
  setProductVariants,
  updateProduct,
} from "../modules/products/product.service.js";
import { hideReview } from "../modules/reviews/review.service.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { computeStaffAccess, levelAllows, type StaffLevel } from "../modules/staff/staff-access.js";
import { addStockItems, setCounterStock } from "../modules/stock/stock.service.js";
import { claimTicket } from "../modules/tickets/ticket.service.js";
import { blockUser, unblockUser } from "../modules/users/user.service.js";
import { generateErrorId } from "../utils/codes.js";
import { formatBRL } from "../utils/money.js";
import { applyActivationStage } from "./activations.js";
import { announceProduct, setProductPhotoFromPanel, setProductRoleChecked } from "./actions/catalog.js";
import { approveOrderPayment, markOrderAsDelivered, recoverAndDeliverOrder, refundOrderAndNotify, rejectOrderPayment, resendOrderDelivery } from "./actions/orders.js";
import { savePixKey, setCartChannels, setOrderTimes, setStaffRoles, setStoreChannels, setStoreMessages, setTicketSettings } from "./actions/settings.js";
import { saveSecuritySettings } from "./actions/security.js";
import { reinstateStore, suspendStore } from "./actions/stores.js";
import { checkOrder } from "./automatic-payments.js";
import { requestReviewIfDelivered } from "./deliveries.js";
import { fetchUnlessGone } from "./discord-errors.js";
import { customerRef } from "./interactions/customer.handlers.js";
import { connectLink } from "./interactions/payment-settings.handlers.js";
import { sendToStaffChannel } from "./notify.js";
import { publishStorePanel } from "./store-panel.js";
import { closeTicket } from "./tickets.js";
import type { View } from "./types.js";
import { brandText } from "./ui/icons.js";
import { text } from "./ui/v2.js";

const SWEEP_MS = 15_000;
const running = new Set<string>();

/** Nível da pessoa na loja AGORA (membro buscado no Discord, sem cache). null = não é da equipe. */
async function memberStaffLevel(client: Client, discordId: string): Promise<StaffLevel | null> {
  const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID);
  const member = await fetchUnlessGone(guild.members.fetch({ user: discordId, force: true }));
  if (!member) return null;
  const settings = await getSettings();
  return computeStaffAccess({
    userId: discordId,
    guildId: guild.id,
    ownerId: guild.ownerId,
    memberRoleIds: [...member.roles.cache.keys()].filter((id) => id !== guild.id),
    roles: guild.roles.cache.map((r) => ({ id: r.id, permissions: r.permissions.bitfield })),
    adminRoleId: settings.adminRoleId,
    supportRoleId: settings.supportRoleId,
  });
}

interface Outcome {
  message: string;
  result?: Record<string, Prisma.InputJsonValue>;
  /** Botão na tela de acompanhamento (ex.: abrir o anúncio publicado). */
  link?: { href: string; label: string };
  /** Cartão de decisão para o canal da equipe (o mesmo que o botão mostraria). */
  staffView?: View;
}

/** Ninguém decide o próprio pedido; dinheiro do Mercado Pago (reembolso, recuperação) só admin. */
async function assertDecisionRights(orderId: string, requesterId: string, level: StaffLevel, money: boolean): Promise<void> {
  const order = await getOrderById(orderId);
  if (order.user.discordId === requesterId && level !== "admin") {
    throw new PermissionError("🔒 Este pedido é seu: peça para outra pessoa da equipe decidir.");
  }
  if (money && isAutomaticPayment(order) && level !== "admin") {
    throw new PermissionError("🔒 Reembolso e recuperação de pedido do Mercado Pago são só para administradores.");
  }
}

/** Mensagens do Discord começam com um emoji de "ok"; na tela do painel o selo já diz isso. */
const plain = (message: string) => message.replace(/^✅\s*/, "");

/** Arquivo que veio do navegador em base64, conferido de novo depois de decodificar. */
function decodeUpload(data: string, maxBytes: number, tooBig: string): Buffer {
  const buffer = Buffer.from(data, "base64");
  if (buffer.length === 0) throw new ValidationError("O arquivo está vazio. Escolha o arquivo de novo.");
  if (buffer.length > maxBytes) throw new ValidationError(tooBig);
  return buffer;
}

const CHECK_TEXTS: Record<string, string> = {
  paid: "O Mercado Pago confirmou o pagamento: pedido entregue.",
  already_paid: "Este pedido já estava pago.",
  pending: "O PIX ainda não foi pago.",
  closed: "A cobrança venceu sem pagamento: o pedido foi encerrado.",
  refunded: "O Mercado Pago marcou este pagamento como devolvido.",
  mismatch: "O pagamento não confere com o pedido. A equipe foi avisada no canal de logs.",
  skipped: "Este pedido não usa o Mercado Pago.",
  error: "O Mercado Pago não respondeu agora. Tente de novo em instantes.",
};

type Runner<T extends CommandType> = (client: Client, payload: CommandPayload<T>, actorId: string) => Promise<Outcome>;

/** O que cada comando faz: as mesmas funções dos botões e comandos do Discord. */
const RUNNERS: { [T in CommandType]: Runner<T> } = {
  "order.approve": async (client, p, actorId) => {
    const r = await approveOrderPayment(client, p.orderId, actorId);
    return { message: r.message, staffView: r.view };
  },
  "order.reject": async (client, p, actorId) => {
    const r = await rejectOrderPayment(client, p.orderId, actorId);
    return { message: r.message, staffView: r.view };
  },
  "order.delivered": async (client, p, actorId) => {
    const r = await markOrderAsDelivered(client, p.orderId, actorId);
    return { message: r.message, staffView: r.view };
  },
  "order.recover": async (client, p, actorId) => {
    const r = await recoverAndDeliverOrder(client, p.orderId, actorId);
    return { message: r.message, staffView: r.view };
  },
  "order.refund": async (client, p, actorId) => {
    const r = await refundOrderAndNotify(client, p.orderId, actorId, { reason: p.reason ?? null, restock: p.restock });
    return { message: r.message, staffView: r.view, result: { restocked: r.restocked ?? 0 } };
  },
  "order.resend": async (client, p) => {
    const r = await resendOrderDelivery(client, p.orderId);
    return { message: r.message, result: { sent: r.sent } };
  },
  "order.check": async (client, p) => {
    const r = await checkOrder(client, p.orderId, "staff_check");
    return { message: CHECK_TEXTS[r.outcome] ?? "Pedido conferido.", result: { outcome: r.outcome } };
  },
  "ticket.claim": async (client, p, actorId) => {
    const ticket = await claimTicket(p.ticketId, actorId);
    if (ticket.channelId) {
      const channel = await client.channels.fetch(ticket.channelId).catch(() => null);
      if (channel?.isSendable()) {
        await channel
          .send({
            content: brandText(`✋ <@${actorId}> assumiu o atendimento e já vai te ajudar, <@${ticket.user.discordId}>!`),
            allowedMentions: { users: [ticket.user.discordId] },
          })
          .catch(() => undefined);
      }
    }
    return { message: `Ticket #${String(ticket.number).padStart(4, "0")} assumido por você.` };
  },
  "ticket.close": async (client, p, actorId) => {
    const ticket = await closeTicket(client, p.ticketId, actorId);
    return { message: `Ticket #${String(ticket.number).padStart(4, "0")} fechado. A conversa foi salva e enviada ao cliente.` };
  },
  "customer.block": async (client, p, actorId) => {
    await blockUser(await customerRef(client, p.discordId), p.reason ?? null, actorId);
    return { message: "Cliente bloqueado: ele não consegue mais finalizar compras." };
  },
  "customer.unblock": async (client, p, actorId) => {
    await unblockUser(await customerRef(client, p.discordId), actorId);
    return { message: "Cliente desbloqueado." };
  },
  "review.hide": async (client, p, actorId) => {
    const review = await hideReview(p.reviewId, actorId);
    const { reviewsChannelId } = await getSettings();
    if (reviewsChannelId && review.messageId) {
      const channel = await client.channels.fetch(reviewsChannelId).catch(() => null);
      if (channel?.isTextBased() && !channel.isDMBased()) await channel.messages.delete(review.messageId).catch(() => undefined);
    }
    return { message: "Avaliação ocultada: ela some do canal público e das médias." };
  },

  "product.create": async (_client, p, actorId) => {
    const product = await createProduct(p, actorId);
    return {
      message: `Produto "${product.name}" criado (ainda parado). Complete a entrega e o estoque e depois ative.`,
      result: { productId: product.id },
    };
  },
  "product.update": async (_client, p, actorId) => {
    await updateProduct(p.productId, { name: p.name, priceCents: p.priceCents, categoryId: p.categoryId }, actorId);
    return { message: "Produto atualizado. Pedidos já criados mantêm o preço da compra." };
  },
  "product.active": async (_client, p, actorId) => {
    const product = await setProductActive(p.productId, p.active, actorId);
    if (product.active && !(await paymentsReady())) {
      return { message: "Produto ativado, mas ninguém consegue pagar ainda: falta a chave PIX (Configurações → Pagamentos)." };
    }
    return { message: product.active ? "Produto ativado: já aparece na loja." : "Produto desativado: não aparece mais na loja." };
  },
  "product.description": async (_client, p, actorId) => {
    await setProductDescription(p.productId, p.description, actorId);
    return { message: "Descrição atualizada." };
  },
  "product.content": async (_client, p, actorId) => {
    await setDeliveryContent(p.productId, p.content, actorId);
    return { message: "Conteúdo de entrega salvo. Ele só é enviado a clientes com pagamento aprovado." };
  },
  "product.photo": async (client, p, actorId) => {
    const photo = p.photo
      ? { contentType: p.photo.contentType, data: decodeUpload(p.photo.data, MAX_PANEL_PHOTO_BYTES, "A foto pode ter no máximo 5 MB.") }
      : null;
    return { message: await setProductPhotoFromPanel(client, { productId: p.productId, photo, url: p.url }, actorId) };
  },
  "product.file": async (_client, p, actorId) => {
    const data = decodeUpload(p.file.data, MAX_DELIVERY_FILE_BYTES, `O arquivo pode ter no máximo ${Math.floor(MAX_DELIVERY_FILE_BYTES / 1024 / 1024)} MB.`);
    const saved = await saveProductFile(p.productId, { name: p.file.name, contentType: p.file.contentType, data }, actorId);
    return { message: `Arquivo "${saved.name}" salvo. Ele será enviado aos próximos compradores.` };
  },
  "product.role": async (client, p, actorId) => ({ message: await setProductRoleChecked(client, p, actorId) }),
  "product.promo": async (_client, p, actorId) => {
    const product = await setProductPromo(p.productId, p.promo, actorId);
    return {
      message: p.promo
        ? `Promoção ligada: ${formatBRL(p.promo.priceCents)} por ${p.promo.hours} hora(s). Os anúncios se atualizam sozinhos.`
        : `Promoção de "${product.name}" encerrada: voltou ao preço normal.`,
    };
  },
  "product.variants": async (_client, p, actorId) => {
    await setProductVariants(p.productId, p.variantIds, actorId);
    return {
      message:
        p.variantIds.length > 0
          ? `${p.variantIds.length} variação(ões) ligada(s). Elas aparecem num menu no anúncio deste produto.`
          : "Este produto ficou sem variações.",
    };
  },
  "product.archive": async (_client, p, actorId) => {
    const product = await getProductOrThrow(p.productId);
    await archiveProduct(p.productId, actorId);
    return { message: `"${product.name}" foi removido da loja e dos carrinhos. Pedidos antigos continuam no histórico.` };
  },
  "product.announce": async (client, p, actorId) => {
    const { url } = await announceProduct(client, p, actorId);
    return {
      message: "Anúncio publicado. Ele se atualiza sozinho quando o preço, a foto ou o estoque mudarem.",
      link: { href: url, label: "Ver o anúncio no Discord" },
    };
  },

  "stock.count": async (_client, p, actorId) => {
    const count = await setCounterStock(p.productId, p.count, actorId);
    return { message: `Estoque definido para ${count} unidade(s).` };
  },
  "stock.keys": async (_client, p, actorId) => {
    const { added, ignored } = await addStockItems(p.productId, p.keys, actorId);
    return {
      message: `${added} chave(s) adicionada(s).${ignored > 0 ? ` ${ignored} linha(s) ignorada(s) por já existirem.` : ""}`,
      result: { added, ignored },
    };
  },
  "category.create": async (_client, p, actorId) => {
    const category = await createCategory(p, actorId);
    return { message: `Categoria "${category.name}" criada.` };
  },
  "category.update": async (_client, p, actorId) => {
    const { categoryId, ...changes } = p;
    const category = await updateCategory(categoryId, changes, actorId);
    return { message: `Categoria "${category.name}" atualizada.` };
  },
  "category.delete": async (_client, p, actorId) => {
    await deleteCategory(p.categoryId, actorId);
    return { message: "Categoria apagada." };
  },
  "coupon.create": async (_client, p, actorId) => {
    const coupon = await createCoupon(p, actorId);
    return { message: `Cupom ${coupon.code} criado: ${describeCoupon(coupon)}.` };
  },
  "coupon.active": async (_client, p, actorId) => {
    const coupon = await setCouponActive(p.couponId, p.active, actorId);
    return { message: `Cupom ${coupon.code} ${coupon.active ? "ligado" : "desligado"}.` };
  },
  "coupon.delete": async (_client, p, actorId) => {
    const coupon = await deleteCoupon(p.couponId, actorId);
    return { message: `Cupom ${coupon.code} apagado. Pedidos antigos continuam mostrando o código usado.` };
  },

  "settings.channels": async (client, p, actorId) => ({ message: plain(await setStoreChannels(client, p, actorId)) }),
  "settings.roles": async (client, p, actorId) => ({ message: plain(await setStaffRoles(client, p, actorId)) }),
  "settings.tickets": async (client, p, actorId) => ({ message: plain(await setTicketSettings(client, p, actorId)) }),
  "settings.carts": async (client, p, actorId) => ({ message: plain(await setCartChannels(client, p, actorId)) }),
  "settings.orders": async (_client, p, actorId) => ({ message: plain(await setOrderTimes(p, actorId)) }),
  "settings.messages": async (client, p, actorId) => {
    const { refreshed } = await setStoreMessages(
      client,
      { title: p.storeTitle, description: p.storeDescription, footer: p.storeFooter, color: p.storeColor, imageUrl: p.storeImageUrl },
      actorId,
    );
    return { message: `Mensagens da loja atualizadas.${refreshed ? " O painel publicado também foi atualizado." : ""}` };
  },
  "store.publishPanel": async (client, _p, actorId) => {
    const { url, created } = await publishStorePanel(client, actorId);
    return { message: created ? "Painel da loja publicado." : "Painel da loja atualizado.", link: { href: url, label: "Ver o painel no Discord" } };
  },
  "payment.pix": async (client, p, actorId) => {
    const { changed } = await savePixKey(client, p, actorId);
    return {
      message: changed
        ? "Chave PIX salva: os próximos pedidos já usam ela. Faça um PIX de teste de R$ 1,00 para conferir o nome no app do banco."
        : "Nada mudou: a chave já era essa.",
    };
  },
  "payment.mode": async (_client, p, actorId) => {
    await setPaymentMode(p.mode, actorId);
    return {
      message:
        p.mode === "mercado_pago"
          ? "Pronto! Os próximos pedidos saem pelo Mercado Pago e são confirmados sozinhos."
          : "Os próximos pedidos voltam a usar o PIX manual (a equipe confere).",
    };
  },
  "payment.connect": async (_client, _p, actorId) => {
    const url = connectLink({ user: { id: actorId }, guildId: env.DISCORD_GUILD_ID });
    if (!url) throw new BusinessRuleError("O Mercado Pago ainda não está disponível neste bot.");
    return { message: "Link pronto. Ele vale 15 minutos e só serve para você, nesta loja.", link: { href: url, label: "Conectar o Mercado Pago" } };
  },

  "security.settings": async (client, p, actorId) => {
    const changes = Object.fromEntries(Object.entries(p).filter(([, value]) => value !== undefined));
    return { message: await saveSecuritySettings(client, changes, actorId) };
  },
  "tenant.suspend": async (client, p, actorId) => ({ message: await suspendStore(client, p.tenantId, p.reason, actorId) }),
  "tenant.reinstate": async (client, p, actorId) => ({ message: await reinstateStore(client, p.tenantId, actorId) }),
  "activation.stage": async (client, p, actorId) => {
    const stage = p.stage as Parameters<typeof applyActivationStage>[2];
    const { order, notified } = await applyActivationStage(client, p.orderId, stage, actorId);
    // Plano ativado: agora sim o cliente recebe o pedido de avaliação (como no botão).
    if (stage === "ACTIVATED") await requestReviewIfDelivered(client, order);
    return {
      message: `Etapa atualizada.${notified === null ? "" : notified ? " O cliente foi avisado." : " ⚠️ Não consegui avisar o cliente (mensagens privadas fechadas)."}`,
    };
  },
  "activation.note": async (_client, p, actorId) => {
    await setActivationNote(p.orderId, p.note, actorId);
    return { message: p.note.trim() ? "Observação salva." : "Observação apagada." };
  },
};

function execute<T extends CommandType>(client: Client, type: T, payload: CommandPayload<T>, actorId: string): Promise<Outcome> {
  return (RUNNERS[type] as Runner<T>)(client, payload, actorId);
}

/** Executa um comando da fila (se for desta loja e deste bot). Nunca lança: o resultado vai para o banco. */
export async function runDashboardCommand(client: Client, id: string): Promise<void> {
  if (running.has(id)) return;
  running.add(id);
  try {
    const command = await getCommand(id);
    if (command?.status !== "PENDING" || !isCommandType(command.type)) return;
    const definition = COMMANDS[command.type];
    if (!hasModule(definition.module)) return; // é do outro bot da loja (Kex × Nyx)
    if ((definition as { central?: boolean }).central && !isCentral()) return; // só o bot da central
    if (!(await claimCommand(id))) return;

    const actorId = command.requestedBy;
    // Conteúdo sensível (chaves, arquivos, PIX) não fica na fila depois de usado.
    const kept = redactPayload(command.type, command.payload) ?? undefined;
    try {
      const parsed = parseCommandPayload(command.type, command.payload);
      if (!parsed.ok) throw new PermissionError(parsed.message);
      // A permissão é conferida de novo aqui, com o membro no servidor agora (quem perdeu o cargo não passa).
      const level = await memberStaffLevel(client, actorId);
      if (!level || !levelAllows(level, definition.level)) {
        throw new PermissionError(definition.level === "admin" ? "🔒 Só administradores da loja podem fazer isso." : "🔒 Só a equipe da loja pode fazer isso.");
      }
      const payload = parsed.payload as Record<string, unknown>;
      if (definition.decision) await assertDecisionRights(payload.orderId as string, actorId, level, definition.decision.money);

      const outcome = await execute(client, command.type, parsed.payload, actorId);
      const result = outcome.link || outcome.result ? { ...outcome.result, ...(outcome.link ? { link: outcome.link } : {}) } : null;
      await finishCommand(id, { status: "DONE", message: outcome.message, result, payload: kept });
      if (outcome.staffView) {
        await sendToStaffChannel(client, { ...outcome.staffView, components: [text(`🖥️ Pelo painel web, por <@${actorId}>.`), ...outcome.staffView.components] }).catch(() => undefined);
      }
      await audit({ type: AuditType.DashboardCommand, actorId, targetType: "command", targetId: id, summary: `${definition.label} pelo painel web: ${outcome.message}` });
    } catch (err) {
      if (isAppError(err)) {
        await finishCommand(id, { status: "FAILED", message: err.userMessage, payload: kept });
        await audit({ type: AuditType.DashboardCommand, actorId, targetType: "command", targetId: id, summary: `${definition.label} pelo painel web recusado: ${err.userMessage}` });
        return;
      }
      const errorId = generateErrorId();
      logger.error({ err, errorId, commandId: id, type: command.type }, "Falha ao executar um comando do painel.");
      await finishCommand(id, {
        status: "FAILED",
        payload: kept,
        errorCode: errorId,
        message: `Algo deu errado. Confira antes de tentar de novo e, se continuar, informe o código ${errorId} ao suporte do Kernyx.`,
      });
    }
  } catch (err) {
    if (!warnIfMissingTable(err)) logger.warn({ err, commandId: id }, "Não consegui ler um comando do painel.");
  } finally {
    running.delete(id);
  }
}

let missingTableWarned = false;

/** Tipos que este bot executa (Kex × Nyx; os da central só no bot da central). */
function runnableTypes(): string[] {
  return (Object.keys(COMMANDS) as CommandType[]).filter((type) => {
    const definition = COMMANDS[type] as { module: "loja" | "seguranca"; central?: boolean };
    return hasModule(definition.module) && (!definition.central || isCentral());
  });
}

/** Banco ainda sem a tabela da fila (migração não aplicada): avisa uma vez só. true = era isso. */
function warnIfMissingTable(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2021") return false;
  if (!missingTableWarned) logger.warn("A fila do painel ainda não existe neste banco (rode npm run db:deploy). As ações do painel ficam paradas.");
  missingTableWarned = true;
  return true;
}

/** Rede de segurança: vence os velhos e roda os que estão esperando (aviso perdido, bot religado). */
export async function sweepDashboardCommands(client: Client): Promise<void> {
  try {
    await expireCommands();
    for (const id of await listPendingCommandIds(undefined, undefined, 20, runnableTypes())) await runDashboardCommand(client, id);
  } catch (err) {
    // Sem a tabela da fila: avisa uma vez e segue tentando depois.
    if (!warnIfMissingTable(err)) logger.warn({ err }, "Falha ao conferir a fila do painel.");
  }
}

/** Escuta a fila do painel (com reconexão) e confere a cada 15 s. Devolve a função que para tudo. */
export function listenForDashboardCommands(client: Client): () => Promise<void> {
  const schema = schemaOfUrl(env.DATABASE_URL);
  const url = new URL(env.DATABASE_URL);
  url.searchParams.delete("schema");
  let stopped = false;
  let current: pg.Client | null = null;
  const sweep = setInterval(() => void sweepDashboardCommands(client), SWEEP_MS);
  sweep.unref();
  void sweepDashboardCommands(client);

  const connect = async (): Promise<void> => {
    if (stopped) return;
    const listener = new pg.Client({ connectionString: url.toString() });
    current = listener;
    const retry = () => {
      if (stopped) return;
      listener.removeAllListeners();
      void listener.end().catch(() => undefined);
      setTimeout(() => void connect(), 10_000).unref();
    };
    listener.on("error", (err) => {
      logger.warn({ err }, "Conexão da fila do painel caiu; reconectando.");
      retry();
    });
    listener.on("notification", (message) => {
      if (message.channel !== DASHBOARD_NOTICE_CHANNEL || !message.payload) return;
      let notice: { tenant?: unknown; id?: unknown; schema?: unknown };
      try {
        notice = JSON.parse(message.payload) as typeof notice;
      } catch {
        return;
      }
      if (notice.tenant !== env.TENANT_ID || typeof notice.id !== "string") return;
      if (typeof notice.schema === "string" && notice.schema !== schema) return; // outro banco (ex.: testes)
      void runDashboardCommand(client, notice.id);
    });
    try {
      await listener.connect();
      await listener.query(`LISTEN ${DASHBOARD_NOTICE_CHANNEL}`);
    } catch (err) {
      logger.warn({ err }, "Não consegui escutar a fila do painel; tentando de novo em 10 segundos.");
      retry();
    }
  };
  void connect();
  return async () => {
    stopped = true;
    clearInterval(sweep);
    await current?.end().catch(() => undefined);
  };
}
