// Configurações da loja no painel (só admin): o mesmo do /config. A chave PIX aparece só mascarada; o
// Mercado Pago é conectado pelo fluxo que já existe (/mp/conectar), com um link gerado pelo bot.
import { MAX_ORDER_EXPIRATION_MINUTES, MAX_REMINDER_MINUTES, MIN_ORDER_EXPIRATION_MINUTES, MIN_REMINDER_MINUTES } from "../../config/constants.js";
import { PIX_KEY_TYPES } from "../../modules/payments/pix-key.js";
import type { Settings } from "../../modules/settings/settings.definitions.js";
import type { Directory } from "../guild-directory.js";
import { html, type SafeHtml } from "../html.js";
import type { Tone } from "../labels.js";
import type { Viewer } from "./actions.js";
import { actionForm, kv, pageHead, status } from "./components.js";
import { channelOptions, directoryMissing, editForm, formPanel, formSection, roleOptions, selectField, textArea, textField } from "./editors.js";
import { icon } from "./icons.js";

interface PaymentInfo {
  mode: "pix_manual" | "mercado_pago";
  /** Chave PIX mascarada (ex.: 5299•••4725) ou null. */
  pixHint: string | null;
  pixName: string | null;
  pixCity: string | null;
  account: { name: string | null; status: string } | null;
}

const ACCOUNT_STATUS: Record<string, [string, Tone]> = {
  CONNECTED: ["Conectada", "ok"],
  ERROR: ["Com erro", "bad"],
  EXPIRED: ["Acesso vencido", "warn"],
  REVOKED: ["Acesso cancelado", "bad"],
};

const row = (...fields: SafeHtml[]) => html`<div class="form-row">${fields}</div>`;

export function settingsBody(input: { viewer: Viewer; settings: Settings; directory: Directory | null; payment: PaymentInfo }): SafeHtml {
  const { viewer, settings: s, directory: dir, payment } = input;
  const back = `/loja/${viewer.storeId}/configuracoes`;
  const base = { viewer, back };
  const account = payment.account;
  const accountStatus = account ? (ACCOUNT_STATUS[account.status] ?? [account.status, "warn" as const]) : null;

  const payments = formPanel("Pagamentos", [
    formSection(
      "Como a loja recebe",
      "PIX manual: o cliente paga na sua chave e a equipe confere. Mercado Pago: cada pedido tem a sua cobrança e é confirmado sozinho.",
      kv([
        ["Agora", status(payment.mode === "mercado_pago" ? "Mercado Pago (automático)" : "PIX manual (a equipe confere)", "info")],
        [
          "Chave PIX",
          payment.pixHint
            ? html`<span class="mono">${payment.pixHint}</span> <span class="faint">· ${payment.pixName ?? ""}, ${payment.pixCity ?? ""}</span>`
            : status("Sem chave PIX: a loja não consegue vender", "bad"),
        ],
        ["Mercado Pago", account && accountStatus ? html`${account.name ?? "Conta conectada"} · ${status(accountStatus[0], accountStatus[1])}` : html`<span class="faint">nenhuma conta conectada</span>`],
      ]),
    ),
    formSection(
      payment.pixHint ? "Trocar a chave PIX" : "Cadastrar a chave PIX",
      "A chave atual não aparece aqui: digite a nova. A equipe é avisada no canal de logs. Depois, faça um PIX de teste de R$ 1,00 e confira o nome no app do banco.",
      editForm({
        ...base,
        type: "payment.pix",
        submit: "Salvar chave PIX",
        confirm: "Salvar esta chave? Os próximos pedidos já usam ela.",
        body: html`${row(
          selectField("type", "Tipo da chave", PIX_KEY_TYPES.map((t) => [t.value, t.label]), "random"),
          textField("key", "Chave", null, { max: 77, required: true }),
        )}${row(
          textField("name", "Nome de quem recebe", payment.pixName, { max: 25, required: true, hint: "Até 25 letras." }),
          textField("city", "Cidade", payment.pixCity, { max: 15, required: true, hint: "Até 15 letras." }),
        )}`,
      }),
    ),
    formSection(
      "Mercado Pago",
      "A conexão usa o fluxo do site do Kernyx e ainda não foi testada com a API real. Testar a conta e desconectar ficam no /config pagamentos do Discord.",
      html`<div class="actions">${actionForm({ storeId: viewer.storeId, csrf: viewer.csrf, back, type: "payment.connect", label: account ? "Trocar a conta conectada" : "Conectar uma conta" })}${
        payment.mode === "mercado_pago"
          ? actionForm({ storeId: viewer.storeId, csrf: viewer.csrf, back, type: "payment.mode", fields: { mode: "pix_manual" }, label: "Voltar para o PIX manual", confirm: "Os próximos pedidos voltam a usar o PIX manual (a equipe confere). Continuar?" })
          : actionForm({
              storeId: viewer.storeId,
              csrf: viewer.csrf,
              back,
              type: "payment.mode",
              fields: { mode: "mercado_pago" },
              label: "Receber pelo Mercado Pago",
              tone: account?.status === "CONNECTED" ? "primary" : "default",
              disabled: account?.status !== "CONNECTED",
              confirm: "Os próximos pedidos saem pelo Mercado Pago e são confirmados sozinhos. Continuar?",
            })
      }</div>${payment.mode !== "mercado_pago" && account?.status !== "CONNECTED" ? html`<p class="help">Para receber pelo Mercado Pago, conecte uma conta primeiro.</p>` : ""}`,
    ),
  ]);

  const discord = formPanel("Servidor", [
    formSection(
      "Painel da loja",
      s.storePanelMessageId ? "Já publicado no canal da loja. Publicar de novo atualiza a mensagem." : "Ainda não publicado.",
      html`<div class="actions">${actionForm({
        storeId: viewer.storeId,
        csrf: viewer.csrf,
        back,
        type: "store.publishPanel",
        label: s.storePanelMessageId ? "Atualizar o painel da loja" : "Publicar o painel da loja",
        tone: "primary",
      })}</div>`,
    ),
    formSection(
      "Canais",
      "Onde fica o painel da loja, onde a equipe recebe os avisos e onde as avaliações aparecem.",
      dir
        ? editForm({
            ...base,
            type: "settings.channels",
            submit: "Salvar canais",
            body: html`${selectField("storeChannelId", "Canal da loja (onde fica o painel)", channelOptions(dir, "text", "— nenhum —"), s.storeChannelId)}${selectField(
              "logChannelId",
              "Canal de logs (só a equipe vê)",
              channelOptions(dir, "text", "— nenhum —"),
              s.logChannelId,
              "Lá aparecem pagamentos e comprovantes: precisa ser privado.",
            )}${selectField("reviewsChannelId", "Canal de avaliações (público)", channelOptions(dir, "text", "— nenhum —"), s.reviewsChannelId)}`,
          })
        : directoryMissing,
    ),
    formSection(
      "Cargos",
      "Também são administradores o dono do servidor e quem tem a permissão Administrador.",
      dir
        ? editForm({
            ...base,
            type: "settings.roles",
            submit: "Salvar cargos",
            confirm: "Salvar os cargos? Quem perder o cargo de administrador ou de suporte perde o acesso a este painel.",
            body: html`${selectField("adminRoleId", "Administradores", roleOptions(dir, "— nenhum —"), s.adminRoleId)}${selectField(
              "supportRoleId",
              "Suporte (equipe)",
              roleOptions(dir, "— nenhum —"),
              s.supportRoleId,
              "É marcado nos avisos de pagamento e ticket.",
            )}${selectField("customerRoleId", "Cliente (dado na primeira compra)", roleOptions(dir, "— nenhum —"), s.customerRoleId)}`,
          })
        : directoryMissing,
    ),
    formSection(
      "Tickets",
      "Categoria onde o bot cria os tickets e quando um ticket parado é fechado.",
      dir
        ? editForm({
            ...base,
            type: "settings.tickets",
            submit: "Salvar tickets",
            body: row(
              selectField("ticketCategoryId", "Categoria dos tickets", channelOptions(dir, "category", "— desligado —"), s.ticketCategoryId, "O bot precisa poder gerenciar canais nela."),
              textField("ticketInactivityHours", "Fechar parado depois de (horas)", String(s.ticketInactivityHours), { type: "number", hint: "0 = nunca." }),
            ),
          })
        : directoryMissing,
    ),
    formSection(
      "Canais de compra",
      "Com a categoria ligada, cada compra ganha um canal privado só da pessoa e da equipe.",
      dir
        ? editForm({
            ...base,
            type: "settings.carts",
            submit: "Salvar canais de compra",
            body: row(
              selectField("cartCategoryId", "Carrinhos", channelOptions(dir, "category", "— desligado (mensagem privada) —"), s.cartCategoryId),
              selectField("orderCategoryId", "Pedidos", channelOptions(dir, "category", "— a mesma dos carrinhos —"), s.orderCategoryId),
            ),
          })
        : directoryMissing,
    ),
  ]);

  const orders = formPanel("Pedidos", [
    formSection(
      "Prazos",
      "Valem para os próximos pedidos. O lembrete tem que vir antes do prazo para pagar.",
      editForm({
        ...base,
        type: "settings.orders",
        submit: "Salvar prazos",
        body: html`${row(
          textField("orderExpirationMinutes", "Minutos para pagar", String(s.orderExpirationMinutes), { type: "number", hint: `De ${MIN_ORDER_EXPIRATION_MINUTES} a ${MAX_ORDER_EXPIRATION_MINUTES}.` }),
          textField("reminderMinutesBefore", "Lembrar antes de vencer (min)", String(s.reminderMinutesBefore), { type: "number", hint: `De ${MIN_REMINDER_MINUTES} a ${MAX_REMINDER_MINUTES}.` }),
        )}${row(
          textField("paymentAlertMinutes", "Lembrar a equipe de conferir (min)", String(s.paymentAlertMinutes), { type: "number", hint: "0 = não lembrar." }),
          textField("paymentTimeoutHours", "Encerrar sem conferência (horas)", String(s.paymentTimeoutHours), { type: "number", hint: "0 = nunca." }),
          textField("cartReminderHours", "Lembrar carrinho esquecido (horas)", String(s.cartReminderHours), { type: "number", hint: "0 = não lembrar." }),
        )}`,
      }),
    ),
    formSection(
      "Mensagens da loja",
      "Título, descrição e cor do painel da loja no Discord.",
      editForm({
        ...base,
        type: "settings.messages",
        submit: "Salvar mensagens",
        body: html`${row(
          textField("storeTitle", "Título", s.storeTitle, { max: 256, required: true }),
          html`<div class="field"><label for="color-${viewer.storeId}">Cor</label><input id="color-${viewer.storeId}" type="color" name="storeColor" value="${s.storeColor.toLowerCase()}"></div>`,
        )}${textArea("storeDescription", "Descrição", s.storeDescription, { max: 2000, rows: 4 })}${row(
          textField("storeFooter", "Rodapé (opcional)", s.storeFooter, { max: 2048 }),
          textField("storeImageUrl", "Imagem (link https://, opcional)", s.storeImageUrl, { max: 2000 }),
        )}`,
      }),
    ),
  ]);

  return html`${pageHead({ title: "Configurações" })}
${viewer.botOnline ? "" : html`<div class="banner banner-warning">${icon("alert")}<span>O bot da loja está parado agora: as alterações ficam esperando por até 15 minutos.</span></div>`}
${payments}
${discord}
${orders}`;
}
