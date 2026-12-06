// Lista de todos os comandos do bot, conforme os módulos ligados (MODULES no .env).
import { hasModule } from "../../config/env.js";
import type { SlashCommand } from "../types.js";
import { adminCommand } from "./admin/index.js";
import { fecharCommand } from "./close.command.js";
import { configCommand } from "./config.command.js";
import { ajudaCommand } from "./help.command.js";
import { painelCommand } from "./panel.command.js";
import { moderarCommand } from "./moderation.command.js";
import { rankingCommand } from "./ranking.command.js";
import { sorteioCommand } from "./giveaway.command.js";
import { segurancaCommand } from "./security.command.js";
import {
  carrinhoCommand,
  comprarCommand,
  lojaCommand,
  meusPedidosCommand,
  pedidoCommand,
  pingCommand,
  produtosCommand,
  suporteCommand,
} from "./shop.commands.js";

/** Comandos que existem em qualquer configuração (com Kex e Nyx no mesmo servidor, cada um tem o seu /ping e /ajuda). */
const common: SlashCommand[] = [pingCommand, ajudaCommand];

const store: SlashCommand[] = [
  configCommand,
  suporteCommand,
  fecharCommand,
  lojaCommand,
  produtosCommand,
  comprarCommand,
  carrinhoCommand,
  meusPedidosCommand,
  pedidoCommand,
  painelCommand,
  adminCommand,
  rankingCommand,
  sorteioCommand,
];

const security: SlashCommand[] = [segurancaCommand, moderarCommand];

export const commands: SlashCommand[] = [
  ...common,
  ...(hasModule("loja") ? store : []),
  ...(hasModule("seguranca") ? security : []),
];

export const commandMap = new Map(commands.map((c) => [c.data.name, c]));
