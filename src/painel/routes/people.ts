// Pessoas: clientes (lista e ficha), avaliações e tickets.
import { NotFoundError } from "../../lib/errors.js";
import { getCustomerProfile, listCustomers } from "../../modules/customers/customer.service.js";
import { getStoreRating, listReviews } from "../../modules/reviews/review.service.js";
import { listRoleGrantsForUser } from "../../modules/roles/role-grant.service.js";
import { tenantDiscordCredentials } from "../../modules/tenants/tenant-registry.js";
import { getTicketById, listTickets } from "../../modules/tickets/ticket.service.js";
import { getTicketTranscript } from "../../modules/tickets/transcript.service.js";
import { transcriptSection } from "../views/people.js";
import { type LoggedContext, notFound } from "../context.js";
import { send } from "../respond.js";
import { layout } from "../views/layout.js";
import { customerBody, customersBody, reviewsBody, ticketBody, ticketsBody } from "../views/people.js";
import { pageParam } from "./orders.js";
import { raw } from "../html.js";
import { customerActions, reviewHideButton, ticketActions } from "../views/actions.js";
import { loadStore, storeFrame, viewerOf } from "./store-guard.js";

export async function customersPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const page = pageParam(ctx.url);
  const { customers, hasNext } = await listCustomers(ctx.url.searchParams.get("busca")?.slice(0, 60), page, store.store.db);
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Clientes`,
      ...storeFrame(store, "clientes"),
      body: customersBody({ storeId, params: ctx.url.searchParams, customers, page, hasNext, now: ctx.now }),
    }),
  );
}

export async function customerPage(ctx: LoggedContext, storeId: string, discordId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const profile = await getCustomerProfile(discordId, store.store.db);
  if (!profile.user) throw notFound();
  const grants = await listRoleGrantsForUser(profile.user.id, store.store.db);
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · ${profile.user.username}`,
      ...storeFrame(store, "clientes"),
      body: customerBody({
        storeId,
        profile,
        grants,
        now: ctx.now,
        actions: store.status.readOnly ? raw("") : customerActions(viewerOf(store), { discordId, blocked: Boolean(profile.user.blockedAt) }),
      }),
    }),
  );
}

export async function reviewsPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const ver = ctx.url.searchParams.get("ver");
  const filter = ver === "hidden" || ver === "all" ? ver : "visible";
  const page = pageParam(ctx.url);
  const [{ reviews, hasNext }, rating] = await Promise.all([listReviews(filter, page, store.store.db), getStoreRating(store.store.db)]);
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Avaliações`,
      ...storeFrame(store, "avaliacoes"),
      body: reviewsBody({
        storeId,
        params: ctx.url.searchParams,
        reviews,
        rating,
        page,
        hasNext,
        now: ctx.now,
        hideButton: store.status.readOnly ? undefined : (r) => reviewHideButton(viewerOf(store), r.id, `/loja/${storeId}/avaliacoes`),
      }),
    }),
  );
}

export async function ticketsPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const status = ctx.url.searchParams.get("ver") === "fechados" ? "CLOSED" : "OPEN";
  const page = pageParam(ctx.url);
  const { tickets, hasNext } = await listTickets(status, page, store.store.db);
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Tickets`,
      ...storeFrame(store, "tickets"),
      body: ticketsBody({ storeId, params: ctx.url.searchParams, tickets, page, hasNext, now: ctx.now }),
    }),
  );
}

export async function ticketPage(ctx: LoggedContext, storeId: string, ticketId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const ticket = await getTicketById(ticketId, store.store.db).catch((err: unknown) => {
    if (err instanceof NotFoundError) throw notFound();
    throw err;
  });
  const guildId = tenantDiscordCredentials(store.store.tenant)?.guildId;
  const transcript = ticket.status === "CLOSED" ? await getTicketTranscript(ticket.id, store.store.db, ctx.now) : null;
  const channelUrl = ticket.channelId && ticket.status === "OPEN" && guildId ? `https://discord.com/channels/${guildId}/${ticket.channelId}` : null;
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Ticket`,
      ...storeFrame(store, "tickets"),
      body: ticketBody({
        storeId,
        ticket,
        channelUrl,
        actions: store.status.readOnly ? raw("") : ticketActions(viewerOf(store), ticket),
        transcript: ticket.status === "CLOSED" ? transcriptSection(transcript) : undefined,
      }),
    }),
  );
}
