// Telas de administração: produto (com botões), listas, cupons e configurações.
import { ButtonStyle, StringSelectMenuBuilder } from "discord.js";
import { env } from "../../config/env.js";
import type { Category, Coupon } from "../../generated/prisma/client.js";
import { couponSummary } from "../../modules/coupons/coupon.service.js";
import { DELIVERY_LABELS, STOCK_MODE_LABELS } from "../../modules/products/product.labels.js";
import { availabilityOf, type ProductFileInfo, type ProductWithCategory } from "../../modules/products/product.service.js";
import type { Settings } from "../../modules/settings/settings.definitions.js";
import { promoActive } from "../../modules/products/pricing.js";
import { formatBRL } from "../../utils/money.js";
import { discordTime, formatDuration, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import { brandText } from "./icons.js";
import type { View } from "../types.js";
import { Colors, hexToColor } from "./theme.js";
import { button, card, divider, facts, row, section, text, type MaybeBlock } from "./v2.js";

interface StockSummary {
  available: number | null;
  reserved: number;
  sold: number;
}

function deliveryStatus(product: ProductWithCategory, file: ProductFileInfo | null): string {
  if (product.deliveryType === "TEXT" || product.deliveryType === "LINK") {
    return product.deliveryContent ? "✅ Conteúdo configurado" : "❌ Falta configurar o conteúdo (botão **Conteúdo**)";
  }
  if (product.deliveryType === "FILE") {
    return file
      ? `✅ ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB, enviado ${discordTime(file.createdAt, "R")})`
      : "❌ Falta enviar o arquivo (botão **Arquivo**)";
  }
  if (product.deliveryType === "KEY") return "🔑 Uma chave do estoque por unidade";
  if (product.deliveryType === "ROLE") {
    return product.deliveryRoleId
      ? `✅ <@&${product.deliveryRoleId}> ${product.roleDays ? `por ${product.roleDays} dia(s) (comprar de novo soma)` : "para sempre"}`
      : "❌ Falta escolher o cargo (botão **Cargo**)";
  }
  return "🤝 A equipe entrega manualmente";
}

/** Cartão do produto para administradores, com botões para editar tudo sem comandos. */
export function productAdminView(
  product: ProductWithCategory,
  stock: StockSummary,
  file: ProductFileInfo | null,
  posts: { channelId: string; url: string }[] = [],
  variants: { names: string[]; mainName: string | null } = { names: [], mainName: null },
): View {
  const stockText =
    stock.available === null
      ? `${STOCK_MODE_LABELS[product.stockMode]} · reservado ${stock.reserved} · vendido ${stock.sold}`
      : `${STOCK_MODE_LABELS[product.stockMode]} · disponível **${stock.available}** · reservado ${stock.reserved} · vendido ${stock.sold}`;
  const header = `## 📦 ${product.name}\n${product.description ? truncate(product.description, 600) : "_Sem descrição._"}`;

  const deliveryButton =
    product.deliveryType === "TEXT" || product.deliveryType === "LINK"
      ? button(CID.adminProductContent(product.id), "Conteúdo", ButtonStyle.Secondary, "📨")
      : product.deliveryType === "FILE"
        ? button(CID.adminProductFile(product.id), "Arquivo", ButtonStyle.Secondary, "📎")
        : product.deliveryType === "ROLE"
          ? button(CID.adminProductRole(product.id), "Cargo", ButtonStyle.Secondary, "👤")
          : null;
  const stockLabel = product.stockMode === "ITEMS" ? "Adicionar chaves" : "Estoque";

  return {
    components: [
      card(product.active ? Colors.success : Colors.neutral, [
        product.imageUrl ? section(header, { thumbnail: product.imageUrl, description: product.name }) : text(header),
        divider(),
        text(
          facts([
            ["Status", product.active ? "🟢 Ativo (visível na loja)" : "⚪ Inativo"],
            [
              "Preço",
              promoActive(product)
                ? `~~${formatBRL(product.priceCents)}~~ **${formatBRL(product.promoPriceCents!)}** · 🔥 promoção até ${discordTime(product.promoEndsAt!, "f")}`
                : `**${formatBRL(product.priceCents)}**`,
            ],
            ["Categoria", product.category?.name ?? "—"],
            ["Entrega", `${DELIVERY_LABELS[product.deliveryType]} · ${deliveryStatus(product, file)}`],
            ["Estoque", stockText],
            variants.mainName
              ? ["Variação de", `**${truncate(variants.mainName, 80)}** (aparece como opção no anúncio dele)`]
              : ["Variações", variants.names.length > 0 ? truncate(variants.names.join(", "), 300) : "nenhuma (botão **Variações**)"],
            [
              "📢 Anúncios",
              posts.length > 0
                ? posts
                    .slice(0, 5)
                    .map((p) => `<#${p.channelId}> ([ver](${p.url}))`)
                    .join(" · ") + (posts.length > 5 ? ` e mais ${posts.length - 5}` : "")
                : "nenhum (botão **Anunciar** publica o produto num canal)",
            ],
            ["Atualizado", discordTime(product.updatedAt, "R")],
          ]),
        ),
        row(
          button(CID.adminProductEdit(product.id), "Editar", ButtonStyle.Primary, "✏️"),
          product.active
            ? button(CID.adminProductToggle(product.id), "Desativar", ButtonStyle.Secondary, "⚪")
            : button(CID.adminProductToggle(product.id), "Ativar", ButtonStyle.Success, "🟢"),
          button(CID.adminProductStock(product.id), stockLabel, ButtonStyle.Secondary, "📦").setDisabled(product.stockMode === "UNLIMITED"),
          button(CID.adminProductDescription(product.id), "Descrição", ButtonStyle.Secondary, "📝"),
          button(CID.adminProductImage(product.id), "Foto", ButtonStyle.Secondary, "🖼️"),
        ),
        row(
          button(CID.adminProductAnnounce(product.id), "Anunciar", ButtonStyle.Success, "📢"),
          ...(deliveryButton ? [deliveryButton] : []),
          button(CID.adminProductVariants(product.id), "Variações", ButtonStyle.Secondary, "🔀").setDisabled(Boolean(variants.mainName)),
          button(CID.adminProductRemove(product.id), "Remover", ButtonStyle.Danger, "🗑️"),
        ),
        row(button(CID.adminProductList, "Todos os produtos", ButtonStyle.Secondary, "📋")),
        text(`-# ID: ${product.id}`),
      ]),
    ],
  };
}

export function productRemoveConfirmView(product: ProductWithCategory): View {
  return {
    components: [
      card(Colors.danger, [
        text(
          `## 🗑️ Remover "${product.name}"?\n` +
            "O produto sai da loja e dos carrinhos. Pedidos antigos continuam no histórico. Esta ação não pode ser desfeita.",
        ),
        row(
          button(CID.adminProductRemoveConfirm(product.id), "Sim, remover", ButtonStyle.Danger),
          button(CID.adminProduct(product.id), "Voltar", ButtonStyle.Secondary),
        ),
      ]),
    ],
  };
}

export function productListView(products: ProductWithCategory[], availability: Map<string, number | null>): View {
  const shown = products.slice(0, 25);
  const lines = shown.map((p) => {
    const available = availabilityOf(availability, p.id);
    return `${p.active ? "🟢" : "⚪"} **${truncate(p.name, 50)}** · ${formatBRL(p.priceCents)} · estoque ${
      available === null ? "∞" : available
    } · ${p.category?.name ?? "sem categoria"}`;
  });
  const blocks: MaybeBlock[] = [
    text(`## 📦 Produtos (${products.length})`),
    divider(),
    text(lines.length > 0 ? truncate(lines.join("\n"), 3000) : "Nenhum produto cadastrado. Crie o primeiro no botão abaixo."),
    products.length > shown.length && text(`-# Mostrando ${shown.length} de ${products.length}. Use /admin produto listar categoria:... para filtrar.`),
  ];
  if (shown.length > 0) {
    blocks.push(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(CID.adminProductSelect)
          .setPlaceholder("👉 Abrir um produto para editar")
          .addOptions(
            shown.map((p) => ({
              label: truncate(p.name, 100),
              value: p.id,
              description: truncate(`${p.active ? "Ativo" : "Inativo"} · ${formatBRL(p.priceCents)}`, 100),
            })),
          ),
      ),
    );
  }
  blocks.push(row(button(CID.adminProductNew, "Novo produto", ButtonStyle.Success, "➕")));
  blocks.push(text("-# 🟢 ativo · ⚪ inativo"));
  return { components: [card(Colors.info, blocks)] };
}

export function categoryListView(categories: (Category & { productCount: number })[]): View {
  const lines = categories.map(
    (c) =>
      `${c.active ? "🟢" : "⚪"} ${c.emoji ? `${c.emoji} ` : ""}**${c.name}** · ${c.productCount} produto(s) · posição ${c.position}`,
  );
  return {
    components: [
      card(Colors.info, [
        text("## 📁 Categorias"),
        divider(),
        text(lines.length > 0 ? truncate(lines.join("\n"), 3500) : "Nenhuma categoria cadastrada."),
      ]),
    ],
  };
}

export function couponListView(coupons: Coupon[]): View {
  const now = Date.now();
  const lines = coupons.map((c) => {
    const expired = c.expiresAt !== null && c.expiresAt.getTime() <= now;
    const icon = !c.active ? "⚪" : expired ? "⌛" : "🟢";
    const validity = c.expiresAt ? ` · ${expired ? "expirou" : "vence"} ${discordTime(c.expiresAt, "R")}` : "";
    return `${icon} **\`${c.code}\`** · ${couponSummary(c)}${validity}`;
  });
  return {
    components: [
      card(Colors.info, [
        text("## 🎟️ Cupons"),
        divider(),
        // Os ícones entram antes do corte, para o corte considerar o tamanho real do texto.
        text(lines.length > 0 ? truncate(brandText(lines.join("\n")), 3500) : "Nenhum cupom cadastrado. Crie com `/admin cupom criar`."),
        text("-# 🟢 ativo · ⚪ desativado · ⌛ expirado"),
      ]),
    ],
  };
}

export function settingsView(settings: Settings, warnings: string[] = []): View {
  const channel = (id: string | null) => (id ? `<#${id}>` : "❌ não configurado");
  const roleText = (id: string | null) => (id ? `<@&${id}>` : "❌ não configurado");
  const off = (value: number, unit: string) => (value > 0 ? `${value} ${unit}` : "desligado");
  return {
    components: [
      card(hexToColor(settings.storeColor), [
        text("## ⚙️ Configurações da loja"),
        divider(),
        text(
          "### Canais e cargos\n" +
            facts([
              ["Loja", `${channel(settings.storeChannelId)} · painel ${settings.storePanelMessageId ? "✅ publicado" : "❌ não publicado"}`],
              ["Logs (privado)", channel(settings.logChannelId)],
              ["Avaliações", channel(settings.reviewsChannelId)],
              ["Tickets", settings.ticketCategoryId ? `categoria <#${settings.ticketCategoryId}>` : "❌ desativado (/config tickets)"],
              [
                "Carrinhos",
                settings.cartCategoryId
                  ? `um canal por comprador em <#${settings.cartCategoryId}>`
                  : "em mensagens só para o cliente (/config carrinhos)",
              ],
              Boolean(settings.cartCategoryId) && [
                "Pedidos",
                `um canal por pedido em <#${settings.orderCategoryId ?? settings.cartCategoryId}>` +
                  (settings.orderCategoryId ? "" : " (junto dos carrinhos; separe em /config carrinhos pedidos:)"),
              ],
              ["Administrador", roleText(settings.adminRoleId)],
              ["Suporte", roleText(settings.supportRoleId)],
              ["Cliente (1ª compra)", settings.customerRoleId ? `<@&${settings.customerRoleId}>` : "nenhum (/config cargos cliente:)"],
            ]),
        ),
        text(
          "### Pedidos e prazos\n" +
            facts([
              ["Prazo para pagar", formatDuration(settings.orderExpirationMinutes)],
              ["Lembrete ao cliente", `${formatDuration(settings.reminderMinutesBefore)} antes de expirar`],
              ["Lembrar a equipe", `após ${off(settings.paymentAlertMinutes, "min")} sem conferência`],
              ["Encerrar sem conferência", off(settings.paymentTimeoutHours, "h")],
              ["Fechar ticket parado", off(settings.ticketInactivityHours, "h sem mensagens")],
              ["Lembrar carrinho esquecido", off(settings.cartReminderHours, "h depois")],
            ]),
        ),
        text(
          "### Aparência e PIX\n" +
            facts([
              ["Título", truncate(settings.storeTitle, 200)],
              ["Cor", settings.storeColor],
              [
                "PIX manual",
                settings.pixKey
                  ? `chave \`••••${settings.pixKey.slice(-4)}\` · ${settings.pixMerchantName} · ${settings.pixMerchantCity}`
                  : env.PIX_KEY
                    ? `chave \`••••${env.PIX_KEY.slice(-4)}\` · ${env.PIX_MERCHANT_NAME} · ${env.PIX_MERCHANT_CITY} (da instalação)`
                    : "não configurado (/config pagamentos)",
              ],
            ]),
        ),
        warnings.length > 0 && divider(),
        warnings.length > 0 && text(`### ⚠️ Atenção\n${warnings.join("\n")}`),
      ]),
    ],
  };
}
