// Ativação dos planos da loja oficial do Kernyx (prazo de até 72 horas): avisos ao cliente,
// bloco no pedido, alertas e telas da equipe. Os horários usam o relógio do Discord
// (<t:...>), que aparece no fuso de quem está vendo.
import { ButtonStyle, LabelBuilder, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { PLAN_ACTIVATION_HOURS } from "../../config/constants.js";
import type { PlanActivation } from "../../generated/prisma/client.js";
import {
  ACTIVATION_STATUS_LABELS,
  type ActivationAlertKey,
  type ActivationHistoryEntry,
  type ActivationStage,
  type ActivationWithOrder,
  activationLabel,
  isActivationLate,
  isActivationOpen,
  MAX_ACTIVATION_NOTE,
} from "../../modules/activations/activation.service.js";
import { formatTicketNumber } from "../../modules/tickets/ticket.service.js";
import { formatBRL } from "../../utils/money.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID, FIELD } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { button, card, divider, facts, linkButton, row, text } from "./v2.js";

/** Aviso mostrado antes da compra de um plano da loja oficial. */
export const PLAN_DEADLINE_NOTICE =
  `⏱️ **Prazo de entrega:** os planos adquiridos na loja oficial Kernyx podem levar até ${PLAN_ACTIVATION_HOURS} horas corridas, ` +
  "após a confirmação do pagamento, para serem disponibilizados.";

const HOUR_MS = 3_600_000;

/** "faltam 13 h" / "atrasado há 2 h" (arredondado; o relógio do Discord ao lado mostra o exato). */
export function remainingText(activation: Pick<PlanActivation, "dueAt">, now = new Date()): string {
  const left = activation.dueAt.getTime() - now.getTime();
  const hours = Math.floor(Math.abs(left) / HOUR_MS);
  const minutes = Math.floor((Math.abs(left) % HOUR_MS) / 60_000);
  const amount = hours > 0 ? `${hours} h${minutes > 0 && hours < 10 ? ` ${minutes} min` : ""}` : `${minutes} min`;
  return left > 0 ? `faltam ${amount}` : `atrasado há ${amount}`;
}

function deadlineLine(activation: Pick<PlanActivation, "dueAt">): string {
  return `${discordTime(activation.dueAt, "f")} (${discordTime(activation.dueAt, "R")})`;
}

/** Como o cliente acha o ID do servidor (no computador e no celular). */
const GUILD_ID_HELP =
  "No Discord, ligue o **Modo desenvolvedor** (Configurações → Avançado). Depois clique com o botão direito no ícone do seu servidor " +
  "(no celular, segure o dedo) → **Copiar ID do servidor**.";

/** "`123…` · informado há 2 h" / "da ativação anterior" / "ainda não informado". */
function guildText(activation: Pick<PlanActivation, "guildId" | "guildInformedAt">): string {
  if (!activation.guildId) return "_ainda não informado_";
  return `\`${activation.guildId}\` · ${activation.guildInformedAt ? `informado ${discordTime(activation.guildInformedAt, "R")}` : "da ativação anterior"}`;
}

const OWNER_TEXT: Record<PlanActivation["status"], string> = {
  WAITING: "A equipe vai preparar o seu bot.",
  IN_PROGRESS: "A equipe está preparando o seu bot agora.",
  READY: "Seu bot está pronto! Falta só adicionar ao seu servidor pelo convite que a equipe mandou no ticket.",
  ACTIVATED: "Seu plano está ativo. Bom proveito!",
  CANCELLED: "Ativação cancelada: o pedido foi reembolsado.",
};

/** Bloco "Ativação do plano" dentro do pedido (cliente ou equipe). */
export function activationBlock(activation: PlanActivation, viewer: "owner" | "staff", now = new Date()): string {
  const late = isActivationLate(activation, now);
  const lines = [
    "### 📦 Ativação do plano",
    facts([
      ["Situação", activationLabel(activation, now)],
      ["Pagamento confirmado", discordTime(activation.startsAt, "f")],
      isActivationOpen(activation) && ["Prazo final", deadlineLine(activation)],
      activation.activatedAt && ["Ativado em", discordTime(activation.activatedAt, "f")],
      (isActivationOpen(activation) || activation.guildId !== null) && ["Servidor", guildText(activation)],
    ]),
  ];
  if (viewer === "owner") {
    lines.push(
      late
        ? "O prazo passou e a ativação ainda não terminou. Desculpa a demora! A equipe já foi avisada; se quiser, fale com a gente pelo ticket."
        : OWNER_TEXT[activation.status],
    );
    if (isActivationOpen(activation) && !activation.guildId) {
      lines.push("👉 Clique em **Informar meu servidor** e cole o ID do servidor onde o bot vai ficar.");
    }
  } else {
    if (activation.note) lines.push(`**Observação:** ${truncate(activation.note, MAX_ACTIVATION_NOTE)}`);
    if (isActivationOpen(activation)) lines.push(`-# ${remainingText(activation, now)}`);
  }
  return lines.join("\n");
}

/** Para o cliente, logo depois da confirmação do pagamento de um plano. */
export function activationStartedDm(order: { id: string; code: string }, activation: PlanActivation): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(`## 📦 Seu plano está confirmado!\nPedido \`${order.code}\``, "kex", "comemorando"),
        divider(),
        text(
          `O Kernyx tem até **${PLAN_ACTIVATION_HOURS} horas corridas** para ativar o seu bot, contadas da confirmação do pagamento ` +
            `(${discordTime(activation.startsAt, "f")}). Quase sempre é bem antes.\n` +
            `**Prazo final:** ${deadlineLine(activation)}\n` +
            "### Próximo passo\n" +
            (activation.guildId
              ? `Vamos usar o mesmo servidor da sua última ativação: \`${activation.guildId}\`. Se for outro servidor, clique em **Trocar servidor**.`
              : `Clique em **Informar meu servidor** e cole o ID do servidor onde o bot vai ficar. ${GUILD_ID_HELP}`),
        ),
        text("-# Você acompanha a situação em **Meus pedidos**. A licença do plano já está no seu cargo. Dúvidas? Abra um ticket no servidor do Kernyx."),
        row(guildButton(order.id, activation), button(CID.orderDetail(order.id), "Ver pedido", ButtonStyle.Secondary, "🧾")),
      ]),
    ],
  };
}

/** Botão do cliente para informar (ou trocar) o servidor do bot. */
export function guildButton(orderId: string, activation: Pick<PlanActivation, "guildId">) {
  return activation.guildId
    ? button(CID.activationGuild(orderId), "Trocar servidor", ButtonStyle.Secondary, "🏠")
    : button(CID.activationGuild(orderId), "Informar meu servidor", ButtonStyle.Primary, "🏠");
}

export function activationGuildModal(activation: Pick<PlanActivation, "orderId" | "guildId">): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId(FIELD.activationGuild)
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMinLength(17)
    .setMaxLength(20)
    .setPlaceholder("Ex.: 123456789012345678");
  if (activation.guildId) input.setValue(activation.guildId);
  return new ModalBuilder()
    .setCustomId(CID.activationGuildSubmit(activation.orderId))
    .setTitle("Servidor do seu bot")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("ID do seu servidor")
        .setDescription("Configurações → Avançado → Modo desenvolvedor; depois, botão direito no servidor → Copiar ID.")
        .setTextInputComponent(input),
    );
}

/** Para o cliente, depois de informar o servidor. */
export function activationGuildSavedView(order: { id: string; code: string }, activation: PlanActivation): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(`## 🏠 Servidor recebido\nPedido \`${order.code}\``, "kex", "joinha"),
        text(
          `Vamos colocar o seu bot no servidor \`${activation.guildId}\`. A equipe já foi avisada.\n` +
            (isActivationOpen(activation) ? `**Prazo final:** ${deadlineLine(activation)}\n` : "") +
            "-# Errou o ID? É só clicar em **Trocar servidor** antes de a ativação terminar.",
        ),
        row(guildButton(order.id, activation), button(CID.orderDetail(order.id), "Ver pedido", ButtonStyle.Secondary, "🧾")),
      ]),
    ],
  };
}

/** Aviso à equipe: o cliente informou (ou trocou) o servidor. */
export function activationGuildStaffView(activation: ActivationWithOrder, previous: string | null, now = new Date()): View {
  const changed = previous !== null && previous !== activation.guildId;
  return {
    components: [
      card(Colors.info, [
        text(`## 🏠 ${changed ? "Cliente trocou o servidor" : "Cliente informou o servidor"}`),
        text(
          facts([
            ["Pedido", `\`${activation.order.code}\``],
            ["Cliente", `<@${activation.order.user.discordId}> (${activation.order.user.username})`],
            ["Servidor", `\`${activation.guildId}\`${changed ? ` (antes: \`${previous}\`)` : ""}`],
            ["Situação", activationLabel(activation, now)],
            isActivationOpen(activation) ? ["Prazo final", `${deadlineLine(activation)} · ${remainingText(activation, now)}`] : null,
          ]),
        ),
        row(button(CID.activationOpen(activation.orderId), "Abrir ativação", ButtonStyle.Primary, "📦")),
      ]),
    ],
  };
}

const STAGE_DM: Partial<Record<ActivationStage, { title: string; body: string; mood: "pensando" | "joinha" | "comemorando" }>> = {
  IN_PROGRESS: { title: "🛠️ Estamos preparando o seu bot", body: "A equipe começou a ativação do seu plano.", mood: "pensando" },
  READY: {
    title: "📬 Seu bot está pronto",
    body: "Falta só adicionar o bot ao seu servidor pelo convite que a equipe mandou no ticket.",
    mood: "joinha",
  },
  ACTIVATED: { title: "✅ Plano ativado!", body: "Seu bot está funcionando. Use `/ajuda` no seu servidor para os primeiros passos.", mood: "comemorando" },
};

/** Para o cliente, quando a equipe muda a etapa (null quando a etapa não gera aviso). */
export function activationUpdatedDm(order: { id: string; code: string }, activation: PlanActivation): View | null {
  const message = STAGE_DM[activation.status as ActivationStage];
  if (!message) return null;
  return {
    components: [
      card(activation.status === "ACTIVATED" ? Colors.success : Colors.info, [
        withCharacter(`## ${message.title}\nPedido \`${order.code}\``, "kex", message.mood),
        text(
          message.body +
            (isActivationOpen(activation) ? `\n**Prazo final:** ${deadlineLine(activation)}` : ""),
        ),
        row(button(CID.orderDetail(order.id), "Ver pedido", ButtonStyle.Secondary, "🧾")),
      ]),
    ],
  };
}

function planNames(activation: ActivationWithOrder): string {
  return truncate(activation.order.items.map((i) => `${i.quantity}x ${i.productName}`).join(", "), 200);
}

const ALERT_TITLES: Record<"inicio" | ActivationAlertKey, string> = {
  inicio: "📦 Nova ativação de plano",
  "24h": "⏳ Ativação de plano: faltam 24 horas",
  "12h": "⏳ Ativação de plano: faltam 12 horas",
  "3h": "⚠️ Ativação de plano: faltam 3 horas",
  atraso: `⏰ Ativação de plano atrasada (passou de ${PLAN_ACTIVATION_HOURS} horas)`,
};

/** Alerta interno no canal de logs (início, 24 h, 12 h, 3 h ou atraso). */
export function activationStaffAlertView(kind: "inicio" | ActivationAlertKey, activation: ActivationWithOrder, now = new Date()): View {
  const urgent = kind === "atraso" || kind === "3h";
  return {
    components: [
      card(kind === "atraso" ? Colors.danger : urgent ? Colors.warning : Colors.info, [
        text(`## ${ALERT_TITLES[kind]}`),
        text(
          facts([
            ["Pedido", `\`${activation.order.code}\` · ${formatBRL(activation.order.totalCents)}`],
            ["Cliente", `<@${activation.order.user.discordId}> (${activation.order.user.username})`],
            ["Plano", planNames(activation)],
            ["Situação", activationLabel(activation, now)],
            ["Prazo final", `${deadlineLine(activation)} · ${remainingText(activation, now)}`],
          ]),
        ),
        kind === "atraso"
          ? text("-# O pedido continua como está: nada é cancelado nem marcado como entregue sozinho. Avise o cliente pelo ticket.")
          : null,
        row(button(CID.activationOpen(activation.orderId), "Abrir ativação", ButtonStyle.Primary, "📦")),
      ]),
    ],
  };
}

/** Fila do /painel: ativações em aberto, as mais urgentes primeiro. */
export function activationsQueueView(activations: ActivationWithOrder[], now = new Date()): View {
  const back = button(CID.panelPeriod("today"), "Voltar ao painel", ButtonStyle.Secondary, "⬅️");
  if (activations.length === 0) {
    return { components: [card(Colors.success, [text("## 📦 Ativações de planos\nNenhuma ativação pendente. 🎉"), row(back)])] };
  }
  const late = activations.filter((a) => isActivationLate(a, now)).length;
  const lines = activations.map(
    (a) =>
      `${isActivationLate(a, now) ? "⏰" : "🕓"} \`${a.order.code}\` · ${truncate(a.order.user.username, 30)} · ${truncate(planNames(a), 60)}\n` +
      `↳ ${ACTIVATION_STATUS_LABELS[a.status]} · prazo ${discordTime(a.dueAt, "f")} · **${remainingText(a, now)}**${a.guildId ? "" : " · 🏠 sem servidor"}`,
  );
  const select = new StringSelectMenuBuilder()
    .setCustomId(CID.activationSelect)
    .setPlaceholder("👉 Abrir uma ativação")
    .addOptions(
      activations.map((a) => ({
        label: truncate(`${a.order.code} · ${a.order.user.username}`, 100),
        value: a.orderId,
        description: truncate(`${ACTIVATION_STATUS_LABELS[a.status]} · ${remainingText(a, now)}`, 100),
      })),
    );
  return {
    components: [
      card(late > 0 ? Colors.danger : Colors.info, [
        text(
          `## 📦 Ativações de planos\n**${activations.length}** em aberto${late > 0 ? ` · ⏰ **${late}** atrasada(s)` : ""} · prazo de ${PLAN_ACTIVATION_HOURS} horas a partir da confirmação do pagamento`,
        ),
        divider(),
        text(truncate(lines.join("\n"), 2600)),
        row(select),
        row(back),
      ]),
    ],
  };
}

const STAGE_BUTTONS: { stage: ActivationStage; label: string; emoji: string; style: ButtonStyle }[] = [
  { stage: "IN_PROGRESS", label: "Em processamento", emoji: "🛠️", style: ButtonStyle.Primary },
  { stage: "READY", label: "Pronto para entrega", emoji: "📬", style: ButtonStyle.Primary },
  { stage: "ACTIVATED", label: "Ativado (entregue)", emoji: "✅", style: ButtonStyle.Success },
];

/** Tela da ativação para a equipe: situação, prazo, tickets do pedido, histórico e botões das etapas. */
export function activationAdminView(
  activation: ActivationWithOrder,
  extra: { history: ActivationHistoryEntry[]; tickets: { number: number; channelId: string | null }[]; guildId: string },
  now = new Date(),
): View {
  const open = isActivationOpen(activation);
  const stageRow =
    activation.status === "CANCELLED"
      ? null
      : activation.status === "ACTIVATED"
        ? row(button(CID.activationStage(activation.orderId, "IN_PROGRESS"), "Reabrir (ativado por engano)", ButtonStyle.Secondary, "↩️"))
        : row(
            ...STAGE_BUTTONS.map((b) =>
              button(CID.activationStage(activation.orderId, b.stage), b.label, b.style, b.emoji).setDisabled(activation.status === b.stage),
            ),
          );
  const history =
    extra.history.length > 0
      ? extra.history.map((h) => `${discordTime(h.at, "f")} · ${h.actorId && h.actorId !== "system" ? `<@${h.actorId}>` : "Kex"} · ${truncate(h.summary, 160)}`).join("\n")
      : "_Sem registros._";
  const ticketLinks = extra.tickets
    .filter((t) => t.channelId)
    .slice(0, 3)
    .map((t) => linkButton(`https://discord.com/channels/${extra.guildId}/${t.channelId}`, `Ticket ${formatTicketNumber(t.number)}`));
  return {
    components: [
      card(isActivationLate(activation, now) ? Colors.danger : activation.status === "ACTIVATED" ? Colors.success : Colors.info, [
        text(`## 📦 Ativação · pedido \`${activation.order.code}\``),
        text(
          facts([
            ["Cliente", `<@${activation.order.user.discordId}> (${activation.order.user.username})`],
            ["Plano", planNames(activation)],
            ["Situação", activationLabel(activation, now)],
            ["Pagamento confirmado", discordTime(activation.startsAt, "f")],
            ["Prazo final", `${deadlineLine(activation)}${open ? ` · **${remainingText(activation, now)}**` : ""}`],
            activation.activatedAt && ["Ativado em", discordTime(activation.activatedAt, "f")],
            ["Servidor do cliente", guildText(activation)],
            activation.handledBy ? ["Último a mexer", `<@${activation.handledBy}>`] : null,
            ["Observação", activation.note ? truncate(activation.note, MAX_ACTIVATION_NOTE) : "_nenhuma_"],
            ["Tickets do pedido", extra.tickets.length > 0 ? extra.tickets.map((t) => formatTicketNumber(t.number)).join(", ") : "nenhum"],
          ]),
        ),
        stageRow,
        row(
          button(CID.activationNote(activation.orderId), "Observação", ButtonStyle.Secondary, "📝"),
          button(CID.orderDetail(activation.orderId), "Ver pedido", ButtonStyle.Secondary, "🧾"),
          button(CID.panelQueue("activations"), "Fila de ativações", ButtonStyle.Secondary, "📋"),
          ...ticketLinks.slice(0, 2),
        ),
        divider(),
        text(`### 🕘 Histórico\n${truncate(history, 1800)}`),
        text("-# A equipe muda a etapa. O prazo vencido nunca marca o pedido como entregue nem cancela nada."),
      ]),
    ],
  };
}

export function activationNoteModal(activation: Pick<PlanActivation, "orderId" | "note">): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId(FIELD.activationNote)
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(MAX_ACTIVATION_NOTE)
    .setPlaceholder("Ex.: aguardando o ID do servidor");
  if (activation.note) input.setValue(activation.note);
  return new ModalBuilder()
    .setCustomId(CID.activationNoteSubmit(activation.orderId))
    .setTitle("Observação da ativação")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Observação da equipe")
        .setDescription("Só a equipe vê. Não coloque tokens nem senhas. Vazio apaga.")
        .setTextInputComponent(input),
    );
}
