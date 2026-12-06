// /admin estoque ...
import type { ChatInputCommandInteraction, SlashCommandSubcommandGroupBuilder } from "discord.js";
import { ValidationError } from "../../../lib/errors.js";
import { getProductOrThrow } from "../../../modules/products/product.service.js";
import { setCounterStock } from "../../../modules/stock/stock.service.js";
import { productAdminScreen } from "../../screens/admin.screens.js";
import { openView } from "../../respond.js";
import { stockKeysModal } from "../../ui/modals.js";

export function buildStockGroup(g: SlashCommandSubcommandGroupBuilder): SlashCommandSubcommandGroupBuilder {
  return g
    .setName("estoque")
    .setDescription("Gerenciar estoque")
    .addSubcommand((s) =>
      s
        .setName("definir")
        .setDescription("Define as unidades disponíveis (estoque de quantidade fixa)")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true))
        .addIntegerOption((o) =>
          o
            .setName("quantidade")
            .setDescription("Unidades disponíveis para venda (não conta as reservadas)")
            .setRequired(true)
            .setMinValue(0)
            .setMaxValue(1_000_000),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("chaves")
        .setDescription("Adiciona chaves/códigos ao estoque (abre um formulário)")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("ver")
        .setDescription("Mostra disponível, reservado e vendido")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true)),
    );
}

export async function handleStock(i: ChatInputCommandInteraction): Promise<void> {
  const sub = i.options.getSubcommand();
  const productId = i.options.getString("produto", true);

  if (sub === "chaves") {
    const product = await getProductOrThrow(productId);
    if (product.stockMode !== "ITEMS") {
      throw new ValidationError("Este produto não usa a lista de chaves/códigos. Use /admin estoque definir.");
    }
    await i.showModal(stockKeysModal(product));
    return;
  }

  await openView(i, async () => {
    switch (sub) {
      case "definir": {
        const count = await setCounterStock(productId, i.options.getInteger("quantidade", true), i.user.id);
        return productAdminScreen(productId, { kind: "success", text: `✅ Estoque definido para ${count} unidade(s).` });
      }
      case "ver":
        return productAdminScreen(productId);
      default:
        throw new ValidationError("Subcomando desconhecido.");
    }
  });
}
