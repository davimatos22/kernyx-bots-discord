// Botões de ação do painel (cada um vira um comando na fila, executado pelo bot da loja). Só aparecem
// as ações que valem para a situação do item e para o nível de quem vê; o servidor confere tudo de novo.
import type { StaffLevel } from "../../modules/staff/staff-access.js";
import type { OrderWithItems } from "../../modules/orders/order.service.js";
import type { TicketWithRefs } from "../../modules/tickets/ticket.service.js";
import { html, raw, type SafeHtml } from "../html.js";
import { actionForm, panel } from "./components.js";
import { icon } from "./icons.js";

export interface Viewer {
  storeId: string;
  csrf: string;
  level: StaffLevel;
  discordId: string;
  /** O bot da loja está dando sinal de vida (sem ele, a ação espera na fila). */
  botOnline: boolean;
}

function offline(viewer: Viewer): SafeHtml {
  return viewer.botOnline
    ? raw("")
    : html`<div class="banner banner-warning">${icon("alert")}<span>O bot da loja está parado agora: as ações ficam esperando por até 15 minutos.</span></div>`;
}

export function orderActions(viewer: Viewer, order: OrderWithItems): SafeHtml {
  const back = `/loja/${viewer.storeId}/pedido/${order.id}`;
  const base = { storeId: viewer.storeId, csrf: viewer.csrf, back, fields: { orderId: order.id } };
  const own = order.user.discordId === viewer.discordId && viewer.level !== "admin";
  const automatic = order.paymentMethod === "MERCADO_PAGO";
  const buttons: SafeHtml[] = [];

  if (!own) {
    if (order.status === "WAITING_PAYMENT") {
      buttons.push(actionForm({ ...base, type: "order.approve", label: "Confirmar pagamento", tone: "primary", icon: "check", confirm: "Você conferiu no app do banco que o PIX caiu? O cliente recebe a entrega na hora." }));
      buttons.push(actionForm({ ...base, type: "order.reject", label: "Recusar pagamento", tone: "danger", confirm: "Recusar o pagamento? O pedido é encerrado e o cliente é avisado." }));
    }
    if (order.status === "PAID") {
      buttons.push(actionForm({ ...base, type: "order.delivered", label: "Marcar como entregue", tone: "primary", confirm: "Você já entregou ao cliente o que faltava?" }));
    }
    if ((order.status === "EXPIRED" || order.status === "FAILED" || order.status === "CANCELLED") && (!automatic || viewer.level === "admin")) {
      buttons.push(actionForm({ ...base, type: "order.recover", label: "Recuperar pedido", confirm: "Recuperar o pedido? Ele volta como pago e o cliente recebe a entrega. Faça isso só se o pagamento caiu." }));
    }
  }
  if (order.status === "PAID" || order.status === "DELIVERED") {
    buttons.push(actionForm({ ...base, type: "order.resend", label: "Reenviar entrega", confirm: "Mandar a entrega de novo por mensagem privada?" }));
  }
  if (order.status === "PENDING" && automatic) {
    buttons.push(actionForm({ ...base, type: "order.check", label: "Conferir no Mercado Pago" }));
  }

  const refund =
    !own && viewer.level === "admin" && (order.status === "PAID" || order.status === "DELIVERED")
      ? html`<details class="danger-zone"><summary>Reembolsar este pedido</summary>${actionForm({
          ...base,
          type: "order.refund",
          label: "Reembolsar pedido",
          tone: "danger",
          confirm: automatic ? "Reembolsar? O Mercado Pago devolve o PIX ao cliente." : "Reembolsar? Depois, devolva o PIX pelo app do banco.",
          extra: html`<div class="form-row"><div class="field"><label for="r-${order.id}">Motivo (opcional)</label><input id="r-${order.id}" type="text" name="reason" maxlength="200"></div>
<div class="field"><label for="s-${order.id}">Devolver as unidades ao estoque?</label><select id="s-${order.id}" name="restock"><option value="nao">Não</option><option value="sim">Sim (só estoque de quantidade fixa)</option></select></div></div>`,
        })}</details>`
      : raw("");

  if (buttons.length === 0 && !own && refund.value === "") return raw("");
  return panel(
    "O que fazer",
    html`${own ? html`<div class="banner banner-info">${icon("info")}<span>Este pedido é seu: outra pessoa da equipe decide sobre ele.</span></div>` : ""}${offline(viewer)}${
      buttons.length ? html`<div class="actions">${buttons}</div>` : ""
    }${refund}`,
  );
}

export function ticketActions(viewer: Viewer, ticket: TicketWithRefs): SafeHtml {
  if (ticket.status !== "OPEN") return raw("");
  const back = `/loja/${viewer.storeId}/ticket/${ticket.id}`;
  const base = { storeId: viewer.storeId, csrf: viewer.csrf, back, fields: { ticketId: ticket.id } };
  return panel(
    "O que fazer",
    html`${offline(viewer)}<div class="actions">${
      ticket.claimedBy === viewer.discordId ? "" : actionForm({ ...base, type: "ticket.claim", label: ticket.claimedBy ? "Assumir no lugar" : "Assumir atendimento", tone: "primary", icon: "chat" })
    }${actionForm({ ...base, type: "ticket.close", label: "Fechar ticket", tone: "danger", confirm: "Fechar o ticket? A conversa é salva e o canal é apagado." })}</div>`,
  );
}

export function customerActions(viewer: Viewer, customer: { discordId: string; blocked: boolean }): SafeHtml {
  const back = `/loja/${viewer.storeId}/cliente/${customer.discordId}`;
  const base = { storeId: viewer.storeId, csrf: viewer.csrf, back, fields: { discordId: customer.discordId } };
  if (customer.discordId === viewer.discordId) return raw("");
  return panel(
    "O que fazer",
    html`${offline(viewer)}${
      customer.blocked
        ? actionForm({ ...base, type: "customer.unblock", label: "Desbloquear cliente", confirm: "Desbloquear? Ele volta a poder comprar." })
        : actionForm({
            ...base,
            type: "customer.block",
            label: "Bloquear cliente",
            tone: "danger",
            confirm: "Bloquear? Ele não consegue mais finalizar compras.",
            extra: html`<label for="b-${customer.discordId}">Motivo (só a equipe vê)</label><input id="b-${customer.discordId}" type="text" name="reason" maxlength="200">`,
          })
    }`,
  );
}

export function reviewHideButton(viewer: Viewer, reviewId: string, back: string): SafeHtml {
  return actionForm({
    storeId: viewer.storeId,
    csrf: viewer.csrf,
    back,
    fields: { reviewId },
    type: "review.hide",
    label: "Ocultar",
    confirm: "Ocultar esta avaliação? Ela some do canal público e das médias.",
  });
}
