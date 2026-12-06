// Administração de produtos por botões e formulários (somente administradores).
import type { ButtonInteraction, ModalSubmitInteraction, StringSelectMenuInteraction } from "discord.js";
import { paymentsReady } from "../../modules/payments/integration.js";
import { MAX_DELIVERY_FILE_BYTES, MAX_KEYS_FILE_BYTES } from "../../config/constants.js";
import type { DeliveryType, StockMode } from "../../generated/prisma/client.js";
import { BusinessRuleError, ValidationError, isAppError } from "../../lib/errors.js";
import { listCategories } from "../../modules/categories/category.service.js";
import {
  archiveProduct,
  createProduct,
  getProductOrThrow,
  saveProductFile,
  setDeliveryContent,
  setProductActive,
  setProductDescription,
  updateProduct,
  listVariantCandidates,
  setProductVariants,
} from "../../modules/products/product.service.js";
import { addStockItems, setCounterStock } from "../../modules/stock/stock.service.js";
import { parseBRL } from "../../utils/money.js";
import { FIELD } from "../custom-ids.js";
import { announceProduct, setProductRoleChecked } from "../actions/catalog.js";
import { requireAdmin } from "../permissions.js";
import { storeProductPhoto } from "../product-photos.js";
import { openView, type ViewInteraction } from "../respond.js";
import { productAdminScreen, productListScreen } from "../screens/admin.screens.js";
import type { ComponentHandler, View } from "../types.js";
import { productRemoveConfirmView } from "../ui/admin.ui.js";
import {
  DELIVERY_OPTIONS,
  STOCK_OPTIONS,
  announceModal,
  deliveryContentModal,
  productCreateModal,
  productDescriptionModal,
  productEditModal,
  productFileModal,
  productImageModal,
  stockCountModal,
  stockKeysModal,
  productRoleModal,
  productVariantsModal,
} from "../ui/modals.js";

/** Tela de administração: confere a permissão, executa e mostra o resultado. */
export async function adminView(i: ViewInteraction, build: () => Promise<View>): Promise<void> {
  await requireAdmin(i);
  await openView(i, build);
}

/** Erros esperados aparecem como aviso no próprio cartão do produto. */
async function onProduct(productId: string, action: () => Promise<View>): Promise<View> {
  try {
    return await action();
  } catch (err) {
    if (isAppError(err)) return productAdminScreen(productId, { kind: "error", text: err.userMessage });
    throw err;
  }
}

function readPriceField(raw: string): number {
  const cents = parseBRL(raw);
  if (cents === null) throw new ValidationError("Preço inválido. Exemplos válidos: 19,90 · 19.90 · R$ 1.234,56");
  return cents;
}

/** Lê o arquivo .txt de chaves enviado no formulário. */
async function readKeysFile(file: { name: string; size: number; url: string; contentType: string | null }): Promise<string> {
  const isText = /\.(txt|csv)$/i.test(file.name) || (file.contentType ?? "").startsWith("text/");
  if (!isText) throw new ValidationError("Envie um arquivo de texto (.txt), com uma chave por linha.");
  if (file.size > MAX_KEYS_FILE_BYTES) throw new ValidationError("O arquivo de chaves pode ter no máximo 1 MB. Divida em partes.");
  const response = await fetch(file.url);
  if (!response.ok) throw new BusinessRuleError("Não consegui baixar o arquivo do Discord. Tente enviar de novo.");
  return Buffer.from(await response.arrayBuffer()).toString("utf8").replace(/^﻿/, "");
}

async function shopCategories() {
  const categories = await listCategories();
  if (categories.length === 0) throw new BusinessRuleError("Crie uma categoria primeiro: /admin categoria criar.");
  return categories;
}

export const adminProduct: ComponentHandler<ButtonInteraction> = (i, [productId = ""]) =>
  adminView(i, () => productAdminScreen(productId));

export const adminProductList: ComponentHandler<ButtonInteraction> = (i) => adminView(i, () => productListScreen());

export const adminProductSelect: ComponentHandler<StringSelectMenuInteraction> = (i) =>
  adminView(i, () => productAdminScreen(i.values[0] ?? ""));

// ---------------------------------------------------------------------
// Criar e editar (formulários)
// ---------------------------------------------------------------------

export const adminProductNew: ComponentHandler<ButtonInteraction> = async (i) => {
  await requireAdmin(i);
  await i.showModal(productCreateModal(await shopCategories()));
};

export const adminProductNewSubmit: ComponentHandler<ModalSubmitInteraction> = (i) =>
  adminView(i, async () => {
    const deliveryType = i.fields.getStringSelectValues(FIELD.productDelivery)[0] as DeliveryType | undefined;
    const stockMode = i.fields.getStringSelectValues(FIELD.productStockMode)[0] as StockMode | undefined;
    if (!DELIVERY_OPTIONS.some((o) => o.value === deliveryType) || !STOCK_OPTIONS.some((o) => o.value === stockMode)) {
      throw new ValidationError("Escolha a entrega e o estoque.");
    }
    const product = await createProduct(
      {
        name: i.fields.getTextInputValue(FIELD.productName),
        priceCents: readPriceField(i.fields.getTextInputValue(FIELD.productPrice)),
        categoryId: i.fields.getStringSelectValues(FIELD.productCategory)[0] ?? "",
        deliveryType: deliveryType!,
        stockMode: stockMode!,
      },
      i.user.id,
    );
    const steps = [
      product.deliveryType === "TEXT" || product.deliveryType === "LINK" ? "📨 **Conteúdo**: o que o cliente recebe" : null,
      product.deliveryType === "FILE" ? "📎 **Arquivo**: o arquivo que o cliente recebe" : null,
      product.deliveryType === "ROLE" ? "👤 **Cargo**: o cargo que o cliente ganha e por quantos dias" : null,
      product.stockMode === "COUNTER" ? "📦 **Estoque**: quantas unidades você tem" : null,
      product.stockMode === "ITEMS" ? "📦 **Adicionar chaves**: uma chave por linha" : null,
      "🖼️ **Foto** e 📝 **Descrição**, se quiser",
      "🟢 **Ativar** quando estiver tudo pronto",
    ].filter(Boolean);
    return productAdminScreen(product.id, {
      kind: "success",
      text: `✅ Produto **${product.name}** criado (ainda inativo).\n**Próximos passos:**\n${steps.map((s) => `• ${s}`).join("\n")}`,
    });
  });

export const adminProductEdit: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  await requireAdmin(i);
  const [product, categories] = await Promise.all([getProductOrThrow(productId), shopCategories()]);
  await i.showModal(productEditModal(product, categories));
};

export const adminProductEditSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      await updateProduct(
        productId,
        {
          name: i.fields.getTextInputValue(FIELD.productName),
          priceCents: readPriceField(i.fields.getTextInputValue(FIELD.productPrice)),
          ...(i.fields.getStringSelectValues(FIELD.productCategory)[0]
            ? { categoryId: i.fields.getStringSelectValues(FIELD.productCategory)[0]! }
            : {}),
        },
        i.user.id,
      );
      return productAdminScreen(productId, {
        kind: "success",
        text: "✅ Produto atualizado. Pedidos já criados mantêm o preço da compra.",
      });
    }),
  );

export const adminProductImage: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  await requireAdmin(i);
  await i.showModal(productImageModal(await getProductOrThrow(productId)));
};

export const adminProductImageSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      const product = await getProductOrThrow(productId);
      const upload = i.fields.getUploadedFiles(FIELD.productPhoto)?.first();
      const link = i.fields.getTextInputValue(FIELD.productImage).trim();
      const imageUrl = upload ? await storeProductPhoto(i.client, product.name, upload) : link || null;
      await updateProduct(productId, { imageUrl }, i.user.id);
      return productAdminScreen(productId, {
        kind: "success",
        text: imageUrl
          ? `🖼️ Foto salva.${upload ? " Ela fica guardada no canal de logs: não apague aquela mensagem." : ""} Os anúncios se atualizam sozinhos.`
          : "🖼️ O produto ficou sem foto. Os anúncios mostram um banner com o nome e o preço.",
      });
    }),
  );

export const adminProductToggle: ComponentHandler<ButtonInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      const current = await getProductOrThrow(productId);
      const product = await setProductActive(productId, !current.active, i.user.id);
      if (product.active && !(await paymentsReady())) {
        return productAdminScreen(productId, {
          kind: "warning",
          text: "🟢 Produto ativado, mas ninguém consegue pagar ainda: falta a chave PIX (**/config pagamentos** → **Configurar PIX**).",
        });
      }
      return productAdminScreen(productId, {
        kind: "success",
        text: product.active ? "🟢 Produto ativado: já aparece na loja." : "⚪ Produto desativado: não aparece mais na loja.",
      });
    }),
  );

// ---------------------------------------------------------------------
// Estoque, descrição, conteúdo e arquivo
// ---------------------------------------------------------------------

export const adminProductStock: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  await requireAdmin(i);
  const product = await getProductOrThrow(productId);
  if (product.stockMode === "UNLIMITED") throw new BusinessRuleError("Este produto tem estoque ilimitado.");
  await i.showModal(product.stockMode === "ITEMS" ? stockKeysModal(product) : stockCountModal(product));
};

export const adminProductStockSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      const raw = i.fields.getTextInputValue(FIELD.stockCount).trim().replace(/\./g, "");
      if (!/^\d{1,7}$/.test(raw)) throw new ValidationError("Digite só números (ex.: 10).");
      const count = await setCounterStock(productId, Number.parseInt(raw, 10), i.user.id);
      return productAdminScreen(productId, { kind: "success", text: `✅ Estoque definido para ${count} unidade(s).` });
    }),
  );

export const adminProductDescription: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  await requireAdmin(i);
  await i.showModal(productDescriptionModal(await getProductOrThrow(productId)));
};

export const adminProductContent: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  await requireAdmin(i);
  const product = await getProductOrThrow(productId);
  if (product.deliveryType !== "TEXT" && product.deliveryType !== "LINK") {
    throw new ValidationError("Este tipo de entrega não usa conteúdo fixo.");
  }
  await i.showModal(deliveryContentModal(product));
};

export const adminProductRole: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  await requireAdmin(i);
  const product = await getProductOrThrow(productId);
  if (product.deliveryType !== "ROLE") throw new ValidationError("Este produto não entrega cargo.");
  await i.showModal(productRoleModal(product));
};

export const adminProductRoleSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      if (!i.guild) throw new ValidationError("Use dentro do servidor.");
      const roleId = i.fields.getSelectedRoles(FIELD.productRole, true).first()?.id;
      if (!roleId) throw new ValidationError("Escolha um cargo.");
      const rawDays = i.fields.getTextInputValue(FIELD.roleDays).trim();
      const days = rawDays === "" ? null : /^\d{1,4}$/.test(rawDays) ? Number.parseInt(rawDays, 10) : Number.NaN;
      if (days !== null && Number.isNaN(days)) throw new ValidationError("Prazo inválido: use só números (ex.: 30) ou deixe vazio.");
      const text = await setProductRoleChecked(i.client, { productId, roleId, days }, i.user.id);
      return productAdminScreen(productId, { kind: "success", text: `👤 ${text}` });
    }),
  );

export const adminProductVariants: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  await requireAdmin(i);
  const product = await getProductOrThrow(productId);
  if (product.variantOfId) throw new BusinessRuleError("Este produto é uma variação. Escolha as variações no produto principal.");
  const candidates = await listVariantCandidates(productId);
  if (candidates.length === 0) {
    throw new BusinessRuleError("Crie antes as outras opções (ex.: \"VIP 90 dias\") na mesma categoria deste produto.");
  }
  await i.showModal(productVariantsModal(product, candidates));
};

export const adminProductVariantsSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      const ids = i.fields.getStringSelectValues(FIELD.productVariants);
      await setProductVariants(productId, [...ids], i.user.id);
      return productAdminScreen(productId, {
        kind: "success",
        text:
          ids.length > 0
            ? `✅ ${ids.length} variação(ões) ligada(s). Elas aparecem num menu no anúncio deste produto.`
            : "✅ Este produto ficou sem variações.",
      });
    }),
  );

export const adminProductFile: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  await requireAdmin(i);
  const product = await getProductOrThrow(productId);
  if (product.deliveryType !== "FILE") throw new ValidationError("Este produto não usa entrega por arquivo.");
  await i.showModal(productFileModal(product));
};

export const adminProductFileSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      const uploaded = i.fields.getUploadedFiles(FIELD.deliveryFile, true).first();
      if (!uploaded) throw new ValidationError("Envie um arquivo.");
      if (uploaded.size > MAX_DELIVERY_FILE_BYTES) {
        throw new ValidationError(`O arquivo pode ter no máximo ${Math.floor(MAX_DELIVERY_FILE_BYTES / 1024 / 1024)} MB.`);
      }
      const response = await fetch(uploaded.url);
      if (!response.ok) throw new BusinessRuleError("Não consegui baixar o arquivo do Discord. Tente enviar de novo.");
      const data = Buffer.from(await response.arrayBuffer());
      const saved = await saveProductFile(productId, { name: uploaded.name, contentType: uploaded.contentType, data }, i.user.id);
      return productAdminScreen(productId, {
        kind: "success",
        text: `📎 Arquivo **${saved.name}** salvo. Ele será enviado aos próximos compradores.`,
      });
    }),
  );

/** Abre o formulário do anúncio (canal + marcar o servidor). */
export const adminProductAnnounce: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  await requireAdmin(i);
  await i.showModal(announceModal(await getProductOrThrow(productId)));
};

export const adminProductAnnounceSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      const channel = i.fields.getSelectedChannels(FIELD.announceChannel, true).first();
      if (!channel) throw new ValidationError("Escolha um canal.");
      const choice = i.fields.getStringSelectValues(FIELD.announceMention)[0];
      const mention = choice === "everyone" || choice === "here" ? choice : null;
      const { url } = await announceProduct(i.client, { productId, channelId: channel.id, mention }, i.user.id);
      return productAdminScreen(productId, {
        kind: "success",
        text: `📢 Anúncio publicado: ${url}\nEle se atualiza sozinho quando o preço, a foto ou o estoque mudarem.`,
      });
    }),
  );

export const adminProductRemove: ComponentHandler<ButtonInteraction> = (i, [productId = ""]) =>
  adminView(i, async () => productRemoveConfirmView(await getProductOrThrow(productId)));

export const adminProductRemoveConfirm: ComponentHandler<ButtonInteraction> = (i, [productId = ""]) =>
  adminView(i, async () => {
    const product = await getProductOrThrow(productId);
    await archiveProduct(productId, i.user.id);
    return productListScreen(undefined, {
      kind: "success",
      text: `🗑️ **${product.name}** foi removido da loja e dos carrinhos. Pedidos antigos continuam no histórico.`,
    });
  });

// ---------------------------------------------------------------------
// Formulários de descrição, conteúdo e chaves (também usados pelos comandos)
// ---------------------------------------------------------------------

export const adminDescriptionSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, async () => {
    const value = i.fields.getTextInputValue(FIELD.description);
    await setProductDescription(productId, value.trim() ? value : null, i.user.id);
    return productAdminScreen(productId, { kind: "success", text: "✅ Descrição atualizada." });
  });

export const adminContentSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      await setDeliveryContent(productId, i.fields.getTextInputValue(FIELD.content), i.user.id);
      return productAdminScreen(productId, {
        kind: "success",
        text: "✅ Conteúdo de entrega salvo. Ele só será enviado a clientes com pagamento aprovado.",
      });
    }),
  );

export const adminKeysSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  adminView(i, () =>
    onProduct(productId, async () => {
      const typed = i.fields.getTextInputValue(FIELD.keys);
      const file = i.fields.getUploadedFiles(FIELD.keysFile)?.first();
      const fromFile = file ? await readKeysFile(file) : "";
      if (!typed.trim() && !fromFile.trim()) throw new ValidationError("Cole as chaves (uma por linha) ou envie um arquivo .txt.");
      const { added, ignored } = await addStockItems(productId, `${typed}
${fromFile}`, i.user.id);
      const extra = ignored > 0 ? ` ${ignored} linha(s) ignorada(s) por já existirem.` : "";
      return productAdminScreen(productId, { kind: "success", text: `✅ ${added} chave(s) adicionada(s).${extra}` });
    }),
  );
