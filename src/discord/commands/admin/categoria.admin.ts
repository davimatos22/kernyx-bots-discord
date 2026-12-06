// /admin categoria ...
import type { ChatInputCommandInteraction, SlashCommandSubcommandGroupBuilder } from "discord.js";
import { ValidationError } from "../../../lib/errors.js";
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
  type CategoryInput,
} from "../../../modules/categories/category.service.js";
import { openView } from "../../respond.js";
import { categoryListView } from "../../ui/admin.ui.js";
import { withNotice } from "../../ui/common.js";
import { readClearable } from "./admin.options.js";

export function buildCategoryGroup(g: SlashCommandSubcommandGroupBuilder): SlashCommandSubcommandGroupBuilder {
  return g
    .setName("categoria")
    .setDescription("Gerenciar categorias")
    .addSubcommand((s) =>
      s
        .setName("criar")
        .setDescription("Cria uma categoria")
        .addStringOption((o) => o.setName("nome").setDescription("Nome da categoria").setRequired(true).setMaxLength(50))
        .addStringOption((o) => o.setName("descricao").setDescription("Descrição curta").setMaxLength(200))
        .addStringOption((o) => o.setName("emoji").setDescription("Emoji (ex.: 🎮)").setMaxLength(64))
        .addIntegerOption((o) =>
          o.setName("posicao").setDescription("Ordem na loja (menor aparece primeiro)").setMinValue(0).setMaxValue(999),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("editar")
        .setDescription("Edita uma categoria")
        .addStringOption((o) =>
          o.setName("categoria").setDescription("Categoria").setRequired(true).setAutocomplete(true),
        )
        .addStringOption((o) => o.setName("nome").setDescription("Novo nome").setMaxLength(50))
        .addStringOption((o) => o.setName("descricao").setDescription("Nova descrição (use - para apagar)").setMaxLength(200))
        .addStringOption((o) => o.setName("emoji").setDescription("Novo emoji (use - para apagar)").setMaxLength(64))
        .addIntegerOption((o) => o.setName("posicao").setDescription("Nova posição").setMinValue(0).setMaxValue(999))
        .addBooleanOption((o) => o.setName("ativo").setDescription("Mostrar esta categoria na loja?")),
    )
    .addSubcommand((s) => s.setName("listar").setDescription("Lista todas as categorias"))
    .addSubcommand((s) =>
      s
        .setName("remover")
        .setDescription("Remove uma categoria sem produtos")
        .addStringOption((o) =>
          o.setName("categoria").setDescription("Categoria").setRequired(true).setAutocomplete(true),
        ),
    );
}

export async function handleCategory(i: ChatInputCommandInteraction): Promise<void> {
  const sub = i.options.getSubcommand();

  await openView(i, async () => {
    switch (sub) {
      case "criar": {
        const category = await createCategory(
          {
            name: i.options.getString("nome", true),
            description: i.options.getString("descricao"),
            emoji: i.options.getString("emoji"),
            ...(i.options.getInteger("posicao") !== null ? { position: i.options.getInteger("posicao")! } : {}),
          },
          i.user.id,
        );
        return withNotice(categoryListView(await listCategories()), {
          kind: "success",
          text: `✅ Categoria **${category.name}** criada.\nPróximo passo: crie produtos com \`/admin produto criar\` ou \`/admin produto listar\` → **Novo produto**.`,
        });
      }

      case "editar": {
        const input: CategoryInput = {};
        const name = i.options.getString("nome");
        const description = readClearable(i, "descricao");
        const emoji = readClearable(i, "emoji");
        const position = i.options.getInteger("posicao");
        const active = i.options.getBoolean("ativo");
        if (name !== null) input.name = name;
        if (description !== undefined) input.description = description;
        if (emoji !== undefined) input.emoji = emoji;
        if (position !== null) input.position = position;
        if (active !== null) input.active = active;
        if (Object.keys(input).length === 0) throw new ValidationError("Informe pelo menos um campo para alterar.");

        const category = await updateCategory(i.options.getString("categoria", true), input, i.user.id);
        return withNotice(categoryListView(await listCategories()), {
          kind: "success",
          text: `✅ Categoria **${category.name}** atualizada.`,
        });
      }

      case "listar":
        return categoryListView(await listCategories());

      case "remover": {
        await deleteCategory(i.options.getString("categoria", true), i.user.id);
        return withNotice(categoryListView(await listCategories()), { kind: "success", text: "✅ Categoria removida." });
      }

      default:
        throw new ValidationError("Subcomando desconhecido.");
    }
  });
}
