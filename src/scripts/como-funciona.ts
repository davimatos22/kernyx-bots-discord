// Publica (ou atualiza no lugar) a mensagem do canal #como-funciona do servidor do Kernyx:
// tudo o que o Kex e a Nyx fazem, os planos e como começar. Usa o bot da loja (Kex).
//   npm run como-funciona            atualiza a mensagem do Kex no canal (ou publica, se não houver)
//   npm run como-funciona -- --ver   só mostra o tamanho da mensagem, sem mexer no Discord
import { MessageFlags, REST, Routes } from "discord.js";
import { env } from "../config/env.js";
import { setCharacterImages } from "../discord/ui/characters.js";
import { setLoadedIcons } from "../discord/ui/icons.js";
import { kernyxIntroView } from "../discord/ui/kernyx-intro.ui.js";
import { ICON_NAMES, type IconName } from "../modules/branding/icon-paths.js";

interface Channel {
  id: string;
  name: string;
  type: number;
}

const rest = new REST().setToken(env.DISCORD_TOKEN);

// Ícones e personagens do próprio bot, como nas outras mensagens dele.
const emojis = (await rest.get(Routes.applicationEmojis(env.DISCORD_CLIENT_ID))) as { items: { id: string; name: string }[] };
setLoadedIcons(
  emojis.items
    .filter((e) => e.name.startsWith("kx_") && (ICON_NAMES as string[]).includes(e.name.slice(3)))
    .map((e) => [e.name.slice(3) as IconName, `<:${e.name}:${e.id}>`]),
);
setCharacterImages(
  emojis.items
    .map((e) => /^kx_c_(kex|nyx)_([a-z]+)_[0-9a-f]{6}$/.exec(e.name)?.slice(1).concat(e.id))
    .filter((m): m is string[] => Boolean(m))
    .map(([who, mood, id]) => [`${who}-${mood}`, `https://cdn.discordapp.com/emojis/${id}.png?size=160`] as [string, string]),
);

const channels = (await rest.get(Routes.guildChannels(env.DISCORD_GUILD_ID))) as Channel[];
const target = channels.find((c) => c.type === 0 && /como-?funciona/.test(c.name));
const plans = channels.find((c) => c.type === 0 && c.name === "planos");
if (!target || !plans) throw new Error("Não achei os canais #como-funciona e #planos no servidor.");

const view = kernyxIntroView({
  plansChannelId: plans.id,
  plansChannelUrl: `https://discord.com/channels/${env.DISCORD_GUILD_ID}/${plans.id}`,
});
const components = view.components.map((c) => c.toJSON());
const textSize = JSON.stringify(components).match(/"content":"(?:[^"\\]|\\.)*"/g)?.join("").length ?? 0;
console.log(`📝 Mensagem com ${view.components.length} cartões e cerca de ${textSize} caracteres de texto (máximo 4000).`);
if (process.argv.includes("--ver")) process.exit(0);

const body = { components, flags: MessageFlags.IsComponentsV2, allowed_mentions: { parse: [] } };
const recent = (await rest.get(Routes.channelMessages(target.id), { query: new URLSearchParams({ limit: "20" }) })) as {
  id: string;
  author: { id: string };
}[];
const mine = recent.find((m) => m.author.id === env.DISCORD_CLIENT_ID);
if (mine) {
  await rest.patch(Routes.channelMessage(target.id, mine.id), { body });
  console.log(`✅ Mensagem do #${target.name} atualizada no lugar (mesma mensagem, mesmo link).`);
} else {
  await rest.post(Routes.channelMessages(target.id), { body });
  console.log(`✅ Mensagem publicada no #${target.name}.`);
}
process.exit(0);
