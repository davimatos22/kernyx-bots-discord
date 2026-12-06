// Verificação das telas na API real do Discord: npm run ui:check
// Envia cada tela de exemplo para o canal de logs (sem notificar ninguém) e apaga em seguida.
// Use depois de mudar qualquer tela: pega erros que só o Discord detecta.
import { MessageFlags, REST, Routes, type AttachmentBuilder } from "discord.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { withNotice } from "../../src/discord/ui/common.js";
import { setCharacterImages } from "../../src/discord/ui/characters.js";
import { setLoadedIcons } from "../../src/discord/ui/icons.js";
import { ICON_NAMES, type IconName } from "../../src/modules/branding/icon-paths.js";
import { linkButton, row } from "../../src/discord/ui/v2.js";
import { getSettings } from "../../src/modules/settings/settings.service.js";
import { buildSampleViews } from "../fixtures/ui-samples.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const rest = new REST().setToken(env.DISCORD_TOKEN);
const { logChannelId } = await getSettings();

// Usa os ícones próprios do bot, como nas mensagens de verdade.
const appEmojis = (await rest.get(Routes.applicationEmojis(env.DISCORD_CLIENT_ID))) as { items: { id: string; name: string }[] };
setLoadedIcons(
  appEmojis.items
    .filter((e) => e.name.startsWith("kx_") && (ICON_NAMES as string[]).includes(e.name.slice(3)))
    .map((e) => [e.name.slice(3) as IconName, `<:${e.name}:${e.id}>`]),
);
// Personagens: kx_c_<personagem>_<expressão>_<versão> (a versão mais nova de cada um).
setCharacterImages(
  appEmojis.items
    .map((e) => /^kx_c_(kex|nyx)_([a-z]+)_[0-9a-f]{6}$/.exec(e.name)?.slice(1).concat(e.id))
    .filter((m): m is string[] => Boolean(m))
    .map(([who, mood, id]) => [`${who}-${mood}`, `https://cdn.discordapp.com/emojis/${id}.png?size=160`] as [string, string]),
);
if (!logChannelId) throw new Error("Configure o canal de logs com /config canais logs:#canal.");

let ok = 0;
const failures: string[] = [];
for (const sample of buildSampleViews()) {
  const view = sample.notice ? withNotice(sample.view, { kind: "success", text: "✅ aviso de teste" }) : sample.view;
  const components = view.components.map((c) => c.toJSON());
  if (sample.dm) components.push(row(linkButton("https://discord.com", "Ir para a loja", "🛒")).toJSON());

  const files = (view.files ?? []).map((f: AttachmentBuilder) => ({ name: f.name!, data: f.attachment as Buffer }));
  const referenced = [...JSON.stringify(components).matchAll(/attachment:\/\/([^"]+)/g)].map((m) => m[1]!);
  for (const name of referenced) if (!files.some((f) => f.name === name)) files.push({ name, data: PNG });

  try {
    const message = (await rest.post(Routes.channelMessages(logChannelId), {
      body: {
        components,
        flags: MessageFlags.IsComponentsV2 | MessageFlags.SuppressNotifications,
        allowed_mentions: { parse: [] },
        attachments: files.map((f, id) => ({ id, filename: f.name })),
      },
      files,
    })) as { id: string };
    await rest.delete(Routes.channelMessage(logChannelId, message.id));
    ok++;
  } catch (err) {
    const e = err as { message?: string; rawError?: unknown };
    failures.push(`❌ ${sample.name}: ${e.message}\n   ${JSON.stringify(e.rawError)?.slice(0, 700)}`);
  }
}
console.log(`✅ ${ok} tela(s) aceitas pelo Discord`);
for (const f of failures) console.log(f);
await prisma.$disconnect();
process.exit(failures.length > 0 ? 1 : 0);
