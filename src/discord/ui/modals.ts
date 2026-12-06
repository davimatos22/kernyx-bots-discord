// Formulários (modals) usados pelo bot.
import {
  ChannelSelectMenuBuilder,
  ChannelType,
  FileUploadBuilder,
  LabelBuilder,
  ModalBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import {
  COUPON_CODE_MAX,
  MAX_DELIVERY_FILE_BYTES,
  MAX_KEYS_PER_BATCH,
  MAX_QTY_PER_ITEM,
  MAX_REVIEW_COMMENT,
} from "../../config/constants.js";
import type { DeliveryType, Order, Product, StockMode } from "../../generated/prisma/client.js";
import type { Settings } from "../../modules/settings/settings.definitions.js";
import { PIX_KEY_TYPES } from "../../modules/payments/pix-key.js";
import { ticketReasons } from "../../modules/tickets/ticket.service.js";
import { formatBRL } from "../../utils/money.js";
import { truncate } from "../../utils/text.js";
import { CID, FIELD } from "../custom-ids.js";

function textField(options: {
  id: string;
  label: string;
  description?: string;
  style: TextInputStyle;
  required: boolean;
  maxLength: number;
  minLength?: number;
  value?: string | null;
  placeholder?: string;
}): LabelBuilder {
  const input = new TextInputBuilder()
    .setCustomId(options.id)
    .setStyle(options.style)
    .setRequired(options.required)
    .setMaxLength(options.maxLength);
  if (options.minLength !== undefined) input.setMinLength(options.minLength);
  if (options.value) input.setValue(truncate(options.value, options.maxLength));
  if (options.placeholder) input.setPlaceholder(options.placeholder);

  const label = new LabelBuilder().setLabel(options.label).setTextInputComponent(input);
  if (options.description) label.setDescription(options.description);
  return label;
}

export function quantityModal(product: Pick<Product, "id" | "name">, current?: number): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.cartQuantitySubmit(product.id))
    .setTitle(truncate(`Quantidade — ${product.name}`, 45))
    .addLabelComponents(
      textField({
        id: FIELD.quantity,
        label: "Quantas unidades você quer?",
        description: `Digite um número de 1 a ${MAX_QTY_PER_ITEM}. Use 0 para remover do carrinho.`,
        style: TextInputStyle.Short,
        required: true,
        minLength: 1,
        maxLength: 2,
        value: current !== undefined ? String(current) : "1",
      }),
    );
}

export function productDescriptionModal(product: Pick<Product, "id" | "name" | "description">): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.adminDescriptionModal(product.id))
    .setTitle(truncate(`Descrição — ${product.name}`, 45))
    .addLabelComponents(
      textField({
        id: FIELD.description,
        label: "Descrição do produto",
        description: "Aceita várias linhas e formatação do Discord. Deixe vazio para remover.",
        style: TextInputStyle.Paragraph,
        required: false,
        maxLength: 2000,
        value: product.description,
      }),
    );
}

export function deliveryContentModal(product: Pick<Product, "id" | "name" | "deliveryType" | "deliveryContent">): ModalBuilder {
  const isLink = product.deliveryType === "LINK";
  return new ModalBuilder()
    .setCustomId(CID.adminContentModal(product.id))
    .setTitle(truncate(`Entrega — ${product.name}`, 45))
    .addLabelComponents(
      textField({
        id: FIELD.content,
        label: isLink ? "Link entregue ao cliente" : "Texto entregue ao cliente",
        description: "Enviado ao cliente somente após o pagamento aprovado.",
        style: isLink ? TextInputStyle.Short : TextInputStyle.Paragraph,
        required: true,
        maxLength: isLink ? 2000 : 3500,
        value: product.deliveryContent,
        ...(isLink ? { placeholder: "https://..." } : {}),
      }),
    );
}

/** Entrega "Cargo": o cargo e o prazo. */
export function productRoleModal(product: Pick<Product, "id" | "name" | "deliveryRoleId" | "roleDays">): ModalBuilder {
  const role = new RoleSelectMenuBuilder().setCustomId(FIELD.productRole).setPlaceholder("Escolha o cargo").setRequired(true);
  if (product.deliveryRoleId) role.setDefaultRoles(product.deliveryRoleId);
  return new ModalBuilder()
    .setCustomId(CID.adminRoleModal(product.id))
    .setTitle(truncate(`Cargo — ${product.name}`, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Cargo que o cliente ganha")
        .setDescription("O cargo do Kex precisa estar acima dele (Configurações → Cargos).")
        .setRoleSelectMenuComponent(role),
      textField({
        id: FIELD.roleDays,
        label: "Por quantos dias",
        description: "Ex.: 30. Deixe vazio para o cargo ser para sempre. Comprar de novo soma os dias.",
        style: TextInputStyle.Short,
        required: false,
        maxLength: 4,
        value: product.roleDays ? String(product.roleDays) : null,
        placeholder: "30",
      }),
    );
}

export function stockKeysModal(product: Pick<Product, "id" | "name">): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.adminKeysModal(product.id))
    .setTitle(truncate(`Chaves — ${product.name}`, 45))
    .addLabelComponents(
      textField({
        id: FIELD.keys,
        label: "Chaves/códigos (uma por linha)",
        description: "Linhas vazias e chaves repetidas são ignoradas.",
        style: TextInputStyle.Paragraph,
        required: false,
        maxLength: 4000,
      }),
      new LabelBuilder()
        .setLabel("Ou envie um arquivo .txt")
        .setDescription(`Uma chave por linha, até ${MAX_KEYS_PER_BATCH} por vez. Bom para muitas chaves.`)
        .setFileUploadComponent(new FileUploadBuilder().setCustomId(FIELD.keysFile).setRequired(false).setMinValues(0).setMaxValues(1)),
    );
}

export function storeMessagesModal(settings: Settings): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.configMessagesModal)
    .setTitle("Mensagens da loja")
    .addLabelComponents(
      textField({
        id: FIELD.storeTitle,
        label: "Título",
        style: TextInputStyle.Short,
        required: true,
        maxLength: 256,
        value: settings.storeTitle,
      }),
      textField({
        id: FIELD.storeDescription,
        label: "Descrição",
        style: TextInputStyle.Paragraph,
        required: true,
        maxLength: 2000,
        value: settings.storeDescription,
      }),
      textField({
        id: FIELD.storeFooter,
        label: "Rodapé (opcional)",
        style: TextInputStyle.Short,
        required: false,
        maxLength: 2048,
        value: settings.storeFooter,
      }),
      textField({
        id: FIELD.storeColor,
        label: "Cor (hexadecimal)",
        description: "Exemplo: #5865F2",
        style: TextInputStyle.Short,
        required: true,
        maxLength: 7,
        value: settings.storeColor,
      }),
      textField({
        id: FIELD.storeImageUrl,
        label: "Imagem/banner (link https, opcional)",
        style: TextInputStyle.Short,
        required: false,
        maxLength: 2000,
        value: settings.storeImageUrl,
      }),
    );
}

/** "Já paguei": nome do pagador e comprovante (ambos opcionais). */
export function paymentClaimModal(order: Pick<Order, "id" | "code" | "totalCents">): ModalBuilder {
  const proof = new LabelBuilder()
    .setLabel("Comprovante do PIX (opcional)")
    .setDescription("Imagem ou PDF do comprovante. Ajuda a equipe a confirmar mais rápido.")
    .setFileUploadComponent(new FileUploadBuilder().setCustomId(FIELD.proof).setRequired(false).setMinValues(0).setMaxValues(1));

  return new ModalBuilder()
    .setCustomId(CID.orderPaidSubmit(order.id))
    .setTitle(truncate(`Já paguei — ${formatBRL(order.totalCents)}`, 45))
    .addLabelComponents(
      textField({
        id: FIELD.payerName,
        label: "Nome de quem pagou (opcional)",
        description: "Como aparece no banco. A equipe usa para achar o seu PIX.",
        style: TextInputStyle.Short,
        required: false,
        maxLength: 100,
        placeholder: "Ex.: Maria da Silva",
      }),
      proof,
    );
}

export function couponModal(from: "cart" | "checkout"): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.cartCouponSubmit(from))
    .setTitle("🎟️ Cupom de desconto")
    .addLabelComponents(
      textField({
        id: FIELD.coupon,
        label: "Código do cupom",
        style: TextInputStyle.Short,
        required: true,
        minLength: 3,
        maxLength: COUPON_CODE_MAX,
        placeholder: "Ex.: BEMVINDO10",
      }),
    );
}

/** defaultReason: assunto já marcado (ex.: "activation" quando o pedido é um plano em ativação). */
export function ticketModal(orderCode?: string, orderId?: string, defaultReason?: string): ModalBuilder {
  const selected = defaultReason ?? (orderCode ? "payment" : undefined);
  const reason = new StringSelectMenuBuilder()
    .setCustomId(FIELD.ticketReason)
    .setPlaceholder("Escolha o assunto")
    .setRequired(true)
    .addOptions(
      ticketReasons().map((r) => ({
        label: r.label,
        value: r.value,
        emoji: r.emoji,
        description: r.description,
        default: r.value === selected,
      })),
    );

  return new ModalBuilder()
    .setCustomId(CID.ticketCreate(orderId))
    .setTitle(orderCode ? truncate(`Ajuda com o pedido ${orderCode}`, 45) : "🎫 Falar com a equipe")
    .addLabelComponents(
      new LabelBuilder().setLabel("Assunto").setStringSelectMenuComponent(reason),
      textField({
        id: FIELD.ticketDescription,
        label: "Conte rapidamente o que aconteceu",
        description: "Assim a equipe já chega sabendo como ajudar.",
        style: TextInputStyle.Paragraph,
        required: false,
        maxLength: 1000,
      }),
    );
}

export function searchModal(): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.shopSearchSubmit)
    .setTitle("🔎 Buscar produto")
    .addLabelComponents(
      textField({
        id: FIELD.search,
        label: "O que você procura?",
        description: "Busca pelo nome e pela descrição dos produtos.",
        style: TextInputStyle.Short,
        required: true,
        minLength: 2,
        maxLength: 100,
        placeholder: "Ex.: premium, chave, curso...",
      }),
    );
}

function categorySelect(categories: { id: string; name: string }[], selectedId?: string | null): LabelBuilder {
  const select = new StringSelectMenuBuilder()
    .setCustomId(FIELD.productCategory)
    .setPlaceholder("Escolha a categoria")
    .setRequired(true)
    .addOptions(
      categories.slice(0, 25).map((c) => ({ label: truncate(c.name, 100), value: c.id, default: c.id === selectedId })),
    );
  return new LabelBuilder().setLabel("Categoria").setStringSelectMenuComponent(select);
}

export const DELIVERY_OPTIONS: { label: string; value: DeliveryType; description: string }[] = [
  { label: "Texto (automática)", value: "TEXT", description: "Um texto enviado por mensagem privada" },
  { label: "Link (automática)", value: "LINK", description: "Um link enviado por mensagem privada" },
  { label: "Chave/código (automática)", value: "KEY", description: "Uma chave diferente por unidade" },
  { label: "Arquivo (automática)", value: "FILE", description: "Um arquivo enviado por mensagem privada" },
  { label: "Manual (pela equipe)", value: "MANUAL", description: "A equipe entrega e marca como entregue" },
  { label: "Cargo (automática)", value: "ROLE", description: "Um cargo no servidor, para sempre ou por alguns dias" },
];

export const STOCK_OPTIONS: { label: string; value: StockMode; description: string }[] = [
  { label: "Quantidade fixa", value: "COUNTER", description: "Ex.: 10 unidades disponíveis" },
  { label: "Ilimitado", value: "UNLIMITED", description: "Nunca esgota" },
  { label: "Lista de chaves/códigos", value: "ITEMS", description: "Escolhido sozinho na entrega por chave/código" },
];

/** Novo produto em um formulário só. Quantidade, descrição e conteúdo vêm depois, pelos botões. */
export function productCreateModal(categories: { id: string; name: string }[]): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.adminProductNewSubmit)
    .setTitle("➕ Novo produto")
    .addLabelComponents(
      textField({ id: FIELD.productName, label: "Nome", style: TextInputStyle.Short, required: true, minLength: 2, maxLength: 80 }),
      textField({
        id: FIELD.productPrice,
        label: "Preço",
        description: "Exemplos: 19,90 · 5 · R$ 1.234,56",
        style: TextInputStyle.Short,
        required: true,
        maxLength: 20,
      }),
      categorySelect(categories),
      new LabelBuilder().setLabel("Entrega").setStringSelectMenuComponent(
        new StringSelectMenuBuilder()
          .setCustomId(FIELD.productDelivery)
          .setPlaceholder("Como o cliente recebe")
          .setRequired(true)
          .addOptions(DELIVERY_OPTIONS),
      ),
      new LabelBuilder().setLabel("Estoque").setStringSelectMenuComponent(
        new StringSelectMenuBuilder()
          .setCustomId(FIELD.productStockMode)
          .setPlaceholder("Como o estoque é controlado")
          .setRequired(true)
          .addOptions(STOCK_OPTIONS),
      ),
    );
}

export function productEditModal(
  product: Pick<Product, "id" | "name" | "priceCents" | "categoryId">,
  categories: { id: string; name: string }[],
): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.adminProductEditSubmit(product.id))
    .setTitle(truncate(`Editar — ${product.name}`, 45))
    .addLabelComponents(
      textField({
        id: FIELD.productName,
        label: "Nome",
        style: TextInputStyle.Short,
        required: true,
        minLength: 2,
        maxLength: 80,
        value: product.name,
      }),
      textField({
        id: FIELD.productPrice,
        label: "Preço",
        description: "Pedidos já criados mantêm o preço da compra.",
        style: TextInputStyle.Short,
        required: true,
        maxLength: 20,
        value: (product.priceCents / 100).toFixed(2).replace(".", ","),
      }),
      categorySelect(categories, product.categoryId),
    );
}

/** Foto do produto: enviada do celular/PC (fica guardada no canal de logs) ou por link. */
export function productImageModal(product: Pick<Product, "id" | "name" | "imageUrl">): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.adminProductImageSubmit(product.id))
    .setTitle(truncate(`Foto — ${product.name}`, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Enviar foto do celular ou do computador")
        .setDescription("PNG, JPG, GIF ou WEBP, até 8 MB. Se enviar, ela substitui a foto atual.")
        .setFileUploadComponent(new FileUploadBuilder().setCustomId(FIELD.productPhoto).setRequired(false).setMinValues(0).setMaxValues(1)),
      textField({
        id: FIELD.productImage,
        label: "Ou um link de imagem (https)",
        description: "Deixe os dois vazios para tirar a foto.",
        style: TextInputStyle.Short,
        required: false,
        maxLength: 2000,
        value: product.imageUrl,
      }),
    );
}

export function stockCountModal(product: Pick<Product, "id" | "name" | "stockCount">): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.adminProductStockSubmit(product.id))
    .setTitle(truncate(`Estoque — ${product.name}`, 45))
    .addLabelComponents(
      textField({
        id: FIELD.stockCount,
        label: "Unidades disponíveis para venda",
        description: "Não inclui as unidades reservadas em pedidos em aberto.",
        style: TextInputStyle.Short,
        required: true,
        maxLength: 7,
        value: String(product.stockCount),
      }),
    );
}

export function productFileModal(product: Pick<Product, "id" | "name">): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.adminProductFileSubmit(product.id))
    .setTitle(truncate(`Arquivo — ${product.name}`, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Arquivo entregue ao cliente")
        .setDescription(`Até ${Math.floor(MAX_DELIVERY_FILE_BYTES / 1024 / 1024)} MB. Quem já comprou continua com o arquivo antigo.`)
        .setFileUploadComponent(new FileUploadBuilder().setCustomId(FIELD.deliveryFile).setRequired(true).setMinValues(1).setMaxValues(1)),
    );
}

export function blockCustomerModal(discordId: string): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.customerBlockSubmit(discordId))
    .setTitle("🚫 Bloquear compras do cliente")
    .addLabelComponents(
      textField({
        id: FIELD.blockReason,
        label: "Motivo (só a equipe vê)",
        style: TextInputStyle.Paragraph,
        required: false,
        maxLength: 300,
        placeholder: "Ex.: avisou pagamento falso 2 vezes",
      }),
    );
}

export function refundModal(order: Pick<Order, "id" | "code" | "totalCents">): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.orderRefundSubmit(order.id))
    .setTitle(truncate(`Reembolsar ${order.code} — ${formatBRL(order.totalCents)}`, 45))
    .addLabelComponents(
      textField({
        id: FIELD.refundReason,
        label: "Motivo (o cliente vê)",
        style: TextInputStyle.Paragraph,
        required: false,
        maxLength: 300,
      }),
      new LabelBuilder()
        .setLabel("Devolver as unidades ao estoque?")
        .setDescription("Só vale para produtos por contador. Chaves já entregues nunca voltam.")
        .setStringSelectMenuComponent(
          new StringSelectMenuBuilder()
            .setCustomId(FIELD.refundRestock)
            .setRequired(true)
            .addOptions(
              { label: "Não devolver", value: "no", default: true },
              { label: "Sim, devolver ao estoque", value: "yes" },
            ),
        ),
    );
}

export function reviewModal(orderId: string, rating: number): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.reviewSubmit(orderId, rating))
    .setTitle(`Sua avaliação: ${"⭐".repeat(Math.max(1, Math.min(5, rating)))}`)
    .addLabelComponents(
      textField({
        id: FIELD.reviewComment,
        label: "Quer deixar um comentário? (opcional)",
        description: "Ele aparece no canal de avaliações da loja.",
        style: TextInputStyle.Paragraph,
        required: false,
        maxLength: MAX_REVIEW_COMMENT,
      }),
    );
}

/** Anunciar o produto num canal (com opção de marcar o servidor). */
export function announceModal(product: Pick<Product, "id" | "name">): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.adminProductAnnounceSubmit(product.id))
    .setTitle(truncate(`Anunciar — ${product.name}`, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Canal do anúncio")
        .setDescription("Todo mundo que vê o canal pode comprar direto pela mensagem.")
        .setChannelSelectMenuComponent(
          new ChannelSelectMenuBuilder()
            .setCustomId(FIELD.announceChannel)
            .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
            .setMinValues(1)
            .setMaxValues(1),
        ),
      new LabelBuilder().setLabel("Avisar o servidor?").setStringSelectMenuComponent(
        new StringSelectMenuBuilder()
          .setCustomId(FIELD.announceMention)
          .setRequired(true)
          .addOptions(
            { label: "Não marcar ninguém", value: "none", default: true },
            { label: "Marcar @here (quem está online)", value: "here" },
            { label: "Marcar @everyone (todo mundo)", value: "everyone" },
          ),
      ),
    );
}

/** Resposta do captcha. */
export function captchaModal(): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.verifyAnswerSubmit)
    .setTitle("🔐 Verificação")
    .addLabelComponents(
      textField({
        id: FIELD.captcha,
        label: "Código da imagem",
        description: "Letras e números, como aparecem na imagem (maiúsculas ou minúsculas).",
        style: TextInputStyle.Short,
        required: true,
        minLength: 4,
        maxLength: 10,
        placeholder: "Ex.: 3A7KX",
      }),
    );
}

/** Quais produtos são opções (variações) deste. */
export function productVariantsModal(
  main: Pick<Product, "id" | "name">,
  candidates: Pick<Product, "id" | "name" | "priceCents" | "variantOfId">[],
): ModalBuilder {
  const select = new StringSelectMenuBuilder()
    .setCustomId(FIELD.productVariants)
    .setPlaceholder("Nenhuma variação")
    .setRequired(false)
    .setMinValues(0)
    .setMaxValues(Math.min(25, candidates.length))
    .addOptions(
      candidates.slice(0, 25).map((p) => ({
        label: truncate(p.name, 100),
        value: p.id,
        description: formatBRL(p.priceCents),
        default: p.variantOfId === main.id,
      })),
    );
  return new ModalBuilder()
    .setCustomId(CID.adminVariantsModal(main.id))
    .setTitle(truncate(`Variações — ${main.name}`, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Outras opções deste produto")
        .setDescription("Elas aparecem num menu no anúncio e na tela deste produto, e somem soltas da vitrine.")
        .setStringSelectMenuComponent(select),
    );
}

/** Chave PIX do modo manual (/config pagamentos → Configurar PIX manual). */
export function pixKeyModal(current: Pick<Settings, "pixKey" | "pixKeyType" | "pixMerchantName" | "pixMerchantCity">): ModalBuilder {
  const type = new StringSelectMenuBuilder()
    .setCustomId(FIELD.pixKeyType)
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(
      PIX_KEY_TYPES.map((t) => ({
        label: t.label,
        value: t.value,
        description: `Ex.: ${t.example}`,
        default: (current.pixKeyType ?? "random") === t.value,
      })),
    );
  return new ModalBuilder()
    .setCustomId(CID.paymentSettingsPixSubmit)
    .setTitle("Chave PIX da loja")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Tipo da chave")
        .setDescription("A mesma chave cadastrada no app do seu banco.")
        .setStringSelectMenuComponent(type),
      textField({
        id: FIELD.pixKey,
        label: "Chave PIX",
        description: "Pode digitar com ou sem pontos e traços.",
        style: TextInputStyle.Short,
        required: true,
        maxLength: 77,
        value: current.pixKey,
        placeholder: "123e4567-e89b-12d3-a456-426614174000",
      }),
      textField({
        id: FIELD.pixName,
        label: "Nome de quem recebe",
        description: "Aparece no app do banco do cliente (até 25 letras, sem acento).",
        style: TextInputStyle.Short,
        required: true,
        maxLength: 25,
        value: current.pixMerchantName,
        placeholder: "Joao Silva",
      }),
      textField({
        id: FIELD.pixCity,
        label: "Cidade",
        description: "Obrigatória no padrão do PIX (até 15 letras).",
        style: TextInputStyle.Short,
        required: true,
        maxLength: 15,
        value: current.pixMerchantCity,
        placeholder: "Sao Paulo",
      }),
    );
}
