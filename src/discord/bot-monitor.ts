// Central do Kernyx: avisa no canal da equipe quando o bot de algum cliente para de dar sinal de vida
// (e quando volta). O PM2 já reinicia bots que caem; o aviso pega o que não volta sozinho
// (token trocado, permissão, erro na configuração). Se a VPS inteira cair, ninguém consegue avisar:
// para isso, use um monitor externo no endereço /saude do site (ex.: UptimeRobot).
import type { Client } from "discord.js";
import { logger } from "../lib/logger.js";
import { isStale, latestPerProduct, readHeartbeats, type Heartbeat } from "../modules/tenants/heartbeat.js";
import { listTenants, tenantDb, type Tenant } from "../modules/tenants/tenant-registry.js";
import { discordTime } from "../utils/text.js";
import { sendToStaffChannel } from "./notify.js";
import type { View } from "./types.js";
import { Colors } from "./ui/theme.js";
import { card, text } from "./ui/v2.js";

/** Bots que já foram avisados como fora do ar (loja:aplicativo). */
const down = new Set<string>();

/** Nome do processo no PM2, para a equipe saber onde olhar. */
export function pm2Name(tenant: Pick<Tenant, "id">, heartbeat: Pick<Heartbeat, "product">): string {
  if (tenant.id === "kernyx") return heartbeat.product === "nyx" ? "nyx" : "loja-bot";
  return `${heartbeat.product === "nyx" ? "nyx" : "loja"}-${tenant.id}`;
}

export function botDownView(tenant: Pick<Tenant, "id" | "name">, heartbeat: Heartbeat): View {
  const name = pm2Name(tenant, heartbeat);
  return {
    components: [
      card(Colors.danger, [
        text(
          `## ⚠️ Bot fora do ar\n**${tenant.name}** (\`${tenant.id}\`) · ${heartbeat.product === "nyx" ? "Nyx" : "Kex"}\n` +
            `Último sinal ${discordTime(heartbeat.at, "R")}.\n` +
            `-# Na hospedagem: \`pm2 status\` e \`pm2 logs ${name}\`. O PM2 tenta religar sozinho.`,
        ),
      ]),
    ],
  };
}

export function botBackView(tenant: Pick<Tenant, "id" | "name">, heartbeat: Heartbeat): View {
  return {
    components: [
      card(Colors.success, [text(`## ✅ Bot de volta\n**${tenant.name}** (\`${tenant.id}\`) · ${heartbeat.product === "nyx" ? "Nyx" : "Kex"} voltou a responder.`)]),
    ],
  };
}

/** Tarefa da central (a cada 5 minutos). */
export async function checkClientBots(client: Client, now = new Date()): Promise<void> {
  for (const tenant of listTenants()) {
    if (!tenant.active) continue;
    let beats: Heartbeat[];
    try {
      beats = latestPerProduct(await readHeartbeats(tenantDb(tenant)));
    } catch (err) {
      logger.warn({ err, tenant: tenant.id }, "Não consegui ler o sinal de vida do cliente.");
      continue;
    }
    for (const heartbeat of beats) {
      const key = `${tenant.id}:${heartbeat.appId}`;
      if (isStale(heartbeat, now)) {
        if (down.has(key)) continue;
        down.add(key);
        await sendToStaffChannel(client, botDownView(tenant, heartbeat), { ping: true });
      } else if (down.delete(key)) {
        await sendToStaffChannel(client, botBackView(tenant, heartbeat));
      }
    }
  }
}
