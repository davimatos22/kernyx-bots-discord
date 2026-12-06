// /admin cliente ver — ficha do cliente (compras, gastos, tickets) e bloqueio pelos botões.
import type { ChatInputCommandInteraction, SlashCommandSubcommandGroupBuilder } from "discord.js";
import { ValidationError } from "../../../lib/errors.js";
import { openView } from "../../respond.js";
import { customerScreen } from "../../screens/admin.screens.js";

export function buildCustomerGroup(g: SlashCommandSubcommandGroupBuilder): SlashCommandSubcommandGroupBuilder {
  return g
    .setName("cliente")
    .setDescription("Ficha dos clientes")
    .addSubcommand((s) =>
      s
        .setName("ver")
        .setDescription("Mostra compras, gastos, tickets e permite bloquear o cliente")
        .addUserOption((o) => o.setName("usuario").setDescription("Cliente").setRequired(true)),
    );
}

export async function handleCustomer(i: ChatInputCommandInteraction): Promise<void> {
  if (i.options.getSubcommand() !== "ver") throw new ValidationError("Subcomando desconhecido.");
  const user = i.options.getUser("usuario", true);
  if (user.bot) throw new ValidationError("Bots não são clientes. 🙂");
  await openView(i, () => customerScreen(i.client, user.id));
}
