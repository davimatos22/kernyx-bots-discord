// /admin — gerenciamento da loja (somente administradores).
// O comando fica escondido para quem não é administrador e, além disso,
// cada uso é conferido no servidor (requireAdmin).
import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { ValidationError } from "../../../lib/errors.js";
import { requireAdmin } from "../../permissions.js";
import type { SlashCommand } from "../../types.js";
import { adminAutocomplete } from "./admin.options.js";
import { buildCategoryGroup, handleCategory } from "./categoria.admin.js";
import { buildCustomerGroup, handleCustomer } from "./cliente.admin.js";
import { buildCouponGroup, handleCoupon } from "./cupom.admin.js";
import { buildStockGroup, handleStock } from "./estoque.admin.js";
import { buildProductGroup, handleProduct } from "./produto.admin.js";

export const adminCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("admin")
    .setDescription("Administração da loja")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommandGroup(buildCategoryGroup)
    .addSubcommandGroup(buildProductGroup)
    .addSubcommandGroup(buildStockGroup)
    .addSubcommandGroup(buildCouponGroup)
    .addSubcommandGroup(buildCustomerGroup),

  async execute(i) {
    await requireAdmin(i);
    switch (i.options.getSubcommandGroup(true)) {
      case "categoria":
        return handleCategory(i);
      case "produto":
        return handleProduct(i);
      case "estoque":
        return handleStock(i);
      case "cupom":
        return handleCoupon(i);
      case "cliente":
        return handleCustomer(i);
      default:
        throw new ValidationError("Grupo de comandos desconhecido.");
    }
  },

  autocomplete: adminAutocomplete,
};
