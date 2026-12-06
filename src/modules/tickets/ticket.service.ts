// Tickets de suporte: registro no banco. A criação do canal no Discord
// fica em src/discord/tickets.ts.
import { MAX_OPEN_TICKETS_PER_USER } from "../../config/constants.js";
import { isCentral } from "../../config/env.js";
import { type Db, prisma } from "../../database/client.js";
import type { Order, Ticket } from "../../generated/prisma/client.js";
import { BusinessRuleError, NotFoundError, PermissionError } from "../../lib/errors.js";
import { ensureUser, type DiscordUserRef } from "../users/user.service.js";

export type TicketWithRefs = Ticket & {
  user: { discordId: string; username: string };
  order: Pick<Order, "id" | "code" | "status" | "totalCents" | "payerName"> | null;
};

const ticketInclude = {
  user: { select: { discordId: true, username: true } },
  order: { select: { id: true, code: true, status: true, totalCents: true, payerName: true } },
} as const;

interface TicketReason {
  value: string;
  label: string;
  emoji: string;
  description: string;
}

const TICKET_REASONS: readonly TicketReason[] = [
  { value: "payment", label: "Pagamento / comprovante", emoji: "💳", description: "Dúvidas sobre o PIX ou envio de comprovante" },
  { value: "delivery", label: "Problema com a entrega", emoji: "📦", description: "Não recebi, chave inválida, link com erro..." },
  { value: "product", label: "Dúvida sobre um produto", emoji: "❓", description: "Antes de comprar, tire suas dúvidas" },
  { value: "other", label: "Outro assunto", emoji: "💬", description: "Qualquer outra coisa" },
];

/** Só na loja oficial do Kernyx: o ticket fica ligado ao pedido do plano em ativação. */
const ACTIVATION_TICKET_REASON: TicketReason = {
  value: "activation",
  label: "Ativação do plano",
  emoji: "🚀",
  description: "Acompanhar a ativação do bot que você comprou",
};

/** Só na loja oficial do Kernyx: denúncia de uma loja de cliente (golpe, produto proibido, sem entrega). */
const REPORT_TICKET_REASON: TicketReason = {
  value: "report",
  label: "Denunciar uma loja",
  emoji: "🚨",
  description: "Golpe, produto proibido ou loja que não entrega",
};

/** Assuntos que o cliente pode escolher (na central, a ativação do plano e a denúncia vêm primeiro). */
export function ticketReasons(central = isCentral()): readonly TicketReason[] {
  return central ? [ACTIVATION_TICKET_REASON, REPORT_TICKET_REASON, ...TICKET_REASONS] : TICKET_REASONS;
}

export function ticketReasonLabel(value: string): string {
  const reason = [ACTIVATION_TICKET_REASON, REPORT_TICKET_REASON, ...TICKET_REASONS].find((r) => r.value === value);
  return reason ? `${reason.emoji} ${reason.label}` : value;
}

/** #0007 */
export function formatTicketNumber(number: number): string {
  return `#${String(number).padStart(4, "0")}`;
}

/** Ticket do canal (o mais recente, se houver mais de um registro com o mesmo canal). */
export function findTicketByChannel(channelId: string): Promise<TicketWithRefs | null> {
  return prisma.ticket.findFirst({ where: { channelId }, orderBy: { createdAt: "desc" }, include: ticketInclude });
}

export async function getTicketById(id: string, db: Db = prisma): Promise<TicketWithRefs> {
  const ticket = await db.ticket.findUnique({ where: { id }, include: ticketInclude });
  if (!ticket) throw new NotFoundError("Ticket não encontrado.");
  return ticket;
}

export async function findOpenTicketsForUser(discordId: string): Promise<Ticket[]> {
  return prisma.ticket.findMany({ where: { status: "OPEN", user: { discordId } }, orderBy: { createdAt: "asc" } });
}

/** Tickets ligados a um pedido e os abertos do cliente (para a equipe achar a conversa da ativação). */
export function listTicketsForOrder(orderId: string, discordId: string): Promise<Pick<Ticket, "number" | "channelId" | "status">[]> {
  return prisma.ticket.findMany({
    where: { OR: [{ orderId }, { status: "OPEN", user: { discordId } }] },
    select: { number: true, channelId: true, status: true },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
}

/** Cria o registro do ticket (o canal é criado logo em seguida). */
export async function createTicketRecord(
  customer: DiscordUserRef,
  input: { reason: string; description: string | null; orderId: string | null },
): Promise<TicketWithRefs> {
  const user = await ensureUser(customer);

  const open = await prisma.ticket.count({ where: { userId: user.id, status: "OPEN" } });
  if (open >= MAX_OPEN_TICKETS_PER_USER) {
    throw new BusinessRuleError("Você já tem um ticket aberto. Continue a conversa por lá.");
  }

  if (input.orderId) {
    const order = await prisma.order.findUnique({ where: { id: input.orderId }, select: { userId: true } });
    if (!order || order.userId !== user.id) throw new PermissionError("🔒 Este pedido não é seu.");
  }

  const ticket = await prisma.ticket.create({
    data: {
      userId: user.id,
      orderId: input.orderId,
      reason: input.reason,
      description: input.description?.trim().slice(0, 1000) || null,
    },
    include: ticketInclude,
  });
  return ticket;
}

export async function attachTicketChannel(ticketId: string, channelId: string): Promise<void> {
  await prisma.ticket.update({ where: { id: ticketId }, data: { channelId } });
}

/** Remove um registro cujo canal não pôde ser criado. */
export async function discardTicket(ticketId: string): Promise<void> {
  await prisma.ticket.delete({ where: { id: ticketId } }).catch(() => undefined);
}

export async function claimTicket(ticketId: string, staffDiscordId: string): Promise<TicketWithRefs> {
  const { count } = await prisma.ticket.updateMany({
    where: { id: ticketId, status: "OPEN" },
    data: { claimedBy: staffDiscordId },
  });
  if (count === 0) throw new BusinessRuleError("Este ticket já foi fechado.");
  return getTicketById(ticketId);
}

/** Fecha o ticket. Retorna null se ele já estava fechado (evita fechar duas vezes). */
export async function closeTicketRecord(ticketId: string, actorId: string): Promise<TicketWithRefs | null> {
  const { count } = await prisma.ticket.updateMany({
    where: { id: ticketId, status: "OPEN" },
    data: { status: "CLOSED", closedAt: new Date(), closedBy: actorId },
  });
  return count === 0 ? null : getTicketById(ticketId);
}

/**
 * O canal do ticket foi apagado (pelo bot ou à mão): encerra o ticket, se ainda
 * estava aberto, e esquece o canal. Retorna o ticket só quando ele foi encerrado agora.
 */
export async function closeTicketByChannel(channelId: string): Promise<TicketWithRefs | null> {
  const ticket = await prisma.ticket.findUnique({ where: { channelId }, select: { id: true } });
  if (!ticket) return null;
  const closed = await closeTicketRecord(ticket.id, "system");
  await clearTicketChannel(ticket.id);
  return closed;
}

/** O canal do ticket não existe mais. */
export async function clearTicketChannel(ticketId: string): Promise<void> {
  await prisma.ticket.updateMany({ where: { id: ticketId }, data: { channelId: null } });
}

/** Tickets fechados cujo canal ainda não foi apagado (ex.: o bot reiniciou antes de apagar). */
export async function listClosedTicketChannels(closedBefore: Date): Promise<{ id: string; number: number; channelId: string }[]> {
  const rows = await prisma.ticket.findMany({
    where: { status: "CLOSED", channelId: { not: null }, closedAt: { lte: closedBefore } },
    select: { id: true, number: true, channelId: true },
    take: 50,
  });
  return rows.map((r) => ({ id: r.id, number: r.number, channelId: r.channelId! }));
}

export async function listOpenTickets(): Promise<TicketWithRefs[]> {
  return prisma.ticket.findMany({
    where: { status: "OPEN" },
    include: ticketInclude,
    orderBy: { createdAt: "asc" },
    take: 25,
  });
}

// ---------------------------------------------------------------------
// Inatividade
// ---------------------------------------------------------------------

export async function listOpenTicketChannels(): Promise<TicketWithRefs[]> {
  return prisma.ticket.findMany({
    where: { status: "OPEN", channelId: { not: null } },
    include: ticketInclude,
    orderBy: { createdAt: "asc" },
    take: 100,
  });
}

export async function markTicketWarned(ticketId: string, warningMessageId: string): Promise<void> {
  await prisma.ticket.update({
    where: { id: ticketId },
    data: { inactivityWarnedAt: new Date(), inactivityWarningId: warningMessageId },
  });
}

export async function clearTicketWarning(ticketId: string): Promise<void> {
  await prisma.ticket.update({ where: { id: ticketId }, data: { inactivityWarnedAt: null, inactivityWarningId: null } });
}

const TICKET_PAGE_SIZE = 25;

/** Tickets da loja (painel web): abertos primeiro ou só os fechados, do mais novo para o mais antigo. */
export async function listTickets(status: "OPEN" | "CLOSED", page = 1, db: Db = prisma): Promise<{ tickets: TicketWithRefs[]; hasNext: boolean }> {
  const rows = await db.ticket.findMany({
    where: { status },
    include: ticketInclude,
    orderBy: status === "OPEN" ? { createdAt: "asc" } : { closedAt: "desc" },
    skip: (Math.max(1, page) - 1) * TICKET_PAGE_SIZE,
    take: TICKET_PAGE_SIZE + 1,
  });
  return { tickets: rows.slice(0, TICKET_PAGE_SIZE), hasNext: rows.length > TICKET_PAGE_SIZE };
}

/** Tickets ligados a um pedido (detalhe do pedido no painel). */
export function listTicketsOfOrder(orderId: string, db: Db = prisma) {
  return db.ticket.findMany({ where: { orderId }, select: { id: true, number: true, status: true, createdAt: true }, orderBy: { createdAt: "asc" } });
}
