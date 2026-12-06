// Telas do módulo de segurança: painel de verificação, captcha e status.
import { ButtonStyle } from "discord.js";
import { discordTime } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { button, card, divider, facts, gallery, row, text } from "./v2.js";

/** Painel público no canal de verificação. */
export function verifyPanelView(input: {
  color: number;
  minAccountDays: number;
  locked: boolean;
  lockedUntil: Date | null;
  /** Banner anexado (attachment://) ou null. */
  bannerUrl?: string | null;
}): View {
  const lockedText =
    input.lockedUntil && input.lockedUntil.getFullYear() < 9999
      ? `até ${discordTime(input.lockedUntil, "t")} (${discordTime(input.lockedUntil, "R")})`
      : "por enquanto";
  return {
    components: [
      card(input.locked ? Colors.warning : input.color, [
        input.bannerUrl && gallery({ url: input.bannerUrl, description: "Verificação" }),
        withCharacter(
          "## 🔐 Verificação\n" +
            "Pra ver o resto do servidor, mostra que você é gente de verdade: " +
            "clica no botão e digita o código da imagem. Leva uns 10 segundos.",
          "nyx", "neutra",
        ),
        divider(),
        text(
          "**1.** Clica em **Verificar-me**.\n" +
            "**2.** Olha o código na imagem e clica em **Digitar código**.\n" +
            "**3.** Pronto, os canais já aparecem pra você." +
            (input.minAccountDays > 0
              ? `\n-# Por segurança, contas do Discord criadas há menos de ${input.minAccountDays} dia(s) não conseguem entrar.`
              : ""),
        ),
        input.locked &&
          text(`🔒 **Verificação pausada ${lockedText}** pra proteger o servidor. Tenta de novo mais tarde.`),
        row(button(CID.verifyStart, input.locked ? "Verificação pausada" : "Verificar-me", ButtonStyle.Success, "✅").setDisabled(input.locked)),
      ]),
    ],
  };
}

/** Desafio: imagem do captcha + botões. A imagem vai anexada em `files`. */
export function captchaView(imageName: string, info: { attemptsLeft?: number } = {}): View {
  return {
    components: [
      card(Colors.info, [
        text("## 🔐 Digite o código da imagem"),
        gallery({ url: `attachment://${imageName}`, description: "Código de verificação" }),
        text(
          "-# Letras e números (maiúsculas ou minúsculas) · o código vale por 5 minutos" +
            (info.attemptsLeft !== undefined ? ` · ${info.attemptsLeft} tentativa(s) restante(s)` : ""),
        ),
        row(
          button(CID.verifyAnswer, "Digitar código", ButtonStyle.Primary, "⌨️"),
          button(CID.verifyStart, "Outra imagem", ButtonStyle.Secondary, "🔄"),
        ),
      ]),
    ],
  };
}

export function verifiedView(roleId: string): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(`## ✅ Verificado!\nVocê ganhou o cargo <@&${roleId}> e já pode ver os canais. Bem-vindo(a)!`, "nyx", "neutra"),
      ]),
    ],
  };
}

export function alreadyVerifiedView(): View {
  return { components: [card(Colors.success, [withCharacter("## ✅ Você já está verificado\nNão precisa fazer mais nada.", "nyx", "neutra")])] };
}

export function accountTooNewView(ageDays: number, minDays: number): View {
  const wait = Math.max(1, minDays - ageDays);
  return {
    components: [
      card(Colors.danger, [
        withCharacter(
          "## ⛔ Conta muito nova\n" +
            `Sua conta do Discord foi criada há ${ageDays} dia(s). Para proteger o servidor contra contas falsas, ` +
            `só contas com pelo menos **${minDays} dia(s)** podem entrar.\nTenta de novo daqui a ${wait} dia(s).`,
          "nyx", "neutra",
        ),
      ]),
    ],
  };
}

export function verificationLockedView(until: Date): View {
  return {
    components: [
      card(Colors.warning, [
        withCharacter(
          `## ⏳ Muitas tentativas erradas\nEspera até ${discordTime(until, "t")} (${discordTime(until, "R")}) e tenta de novo.`,
          "nyx", "neutra",
        ),
      ]),
    ],
  };
}

export function verificationPausedView(): View {
  return {
    components: [
      card(Colors.warning, [
        withCharacter("## 🔒 Verificação pausada\nO servidor tá se protegendo de um ataque agora. Tenta de novo em alguns minutos.", "nyx", "neutra"),
      ]),
    ],
  };
}

/** Aviso para a equipe: muitas verificações de uma vez. */
export function raidAlertView(count: number, minutes: number): View {
  return {
    components: [
      card(Colors.danger, [
        text(
          "## 🚨 Possível ataque ao servidor\n" +
            `**${count}** contas tentaram se verificar no último minuto. A verificação foi **trancada por ${minutes} minutos** ` +
            "e reabre sozinha.\n-# Para reabrir antes: /seguranca destrancar · para manter fechada: /seguranca trancar",
        ),
      ]),
    ],
  };
}

interface SecurityStatus {
  color: number;
  verifyChannelId: string | null;
  verifiedRoleId: string | null;
  panelPublished: boolean;
  minAccountDays: number;
  raidLimit: number;
  lockedUntil: Date | null;
  welcomeChannelId: string | null;
  welcomeGeneralChannelId: string | null;
  automod: string;
  serverLogChannelId: string | null;
  antinuke: string;
  checks: { ok: boolean; text: string }[];
  stats: { passed24h: number; passed7d: number; blocked7d: number; failed7d: number };
}

export function securityStatusView(status: SecurityStatus): View {
  const lock =
    status.lockedUntil && status.lockedUntil.getTime() > Date.now()
      ? status.lockedUntil.getFullYear() >= 9999
        ? "🔒 trancada (manual)"
        : `🔒 trancada até ${discordTime(status.lockedUntil, "t")}`
      : "🔓 aberta";
  return {
    components: [
      card(status.color, [
        text("## 🛡️ Segurança do servidor"),
        divider(),
        text(
          facts([
            ["Canal de verificação", status.verifyChannelId ? `<#${status.verifyChannelId}>` : "❌ não configurado"],
            ["Cargo de verificado", status.verifiedRoleId ? `<@&${status.verifiedRoleId}>` : "❌ não configurado"],
            ["Painel", status.panelPublished ? "✅ publicado" : "❌ não publicado (/seguranca publicar)"],
            ["Idade mínima da conta", status.minAccountDays > 0 ? `${status.minAccountDays} dia(s)` : "sem limite"],
            ["Anti-ataque", status.raidLimit > 0 ? `tranca com mais de ${status.raidLimit} verificações/minuto` : "desligado"],
            [
              "Boas-vindas",
              status.welcomeChannelId
                ? `<#${status.welcomeChannelId}>${status.welcomeGeneralChannelId ? ` · "chegou" em <#${status.welcomeGeneralChannelId}>` : ""}`
                : "desligadas (/seguranca boasvindas)",
            ],
            ["Anti-spam", status.automod],
            ["Registro do servidor", status.serverLogChannelId ? `<#${status.serverLogChannelId}>` : "desligado (/seguranca registro)"],
            ["Proteção contra nuke", status.antinuke],
            ["Situação", lock],
          ]),
        ),
        divider(),
        text(
          "### 📊 Últimos dias\n" +
            `✅ **${status.stats.passed24h}** verificados nas últimas 24h · **${status.stats.passed7d}** em 7 dias\n` +
            `⛔ **${status.stats.blocked7d}** contas novas barradas · ❌ **${status.stats.failed7d}** bloqueios por erros (7 dias)`,
        ),
        divider(),
        text(`### ✔️ Conferência da configuração\n${status.checks.map((c) => `${c.ok ? "✅" : "⚠️"} ${c.text}`).join("\n")}`),
      ]),
    ],
  };
}

/** A verificação não consegue dar o cargo: explica para a equipe, acalma o membro. */
export function setupProblemView(problem: string, forStaff: boolean): View {
  return {
    components: [
      card(Colors.warning, [
        text(
          forStaff
            ? `## ⚙️ A verificação ainda não está pronta\nNão dá para dar o cargo porque ${problem}.\nDepois de corrigir, use **/seguranca ver** para conferir.`
            : "## 🛠️ Verificação em manutenção\nA equipe já foi avisada. Tenta de novo daqui a pouco.",
        ),
      ]),
    ],
  };
}

// ---------------------------------------------------------------------
// Boas-vindas
// ---------------------------------------------------------------------

/** Mensagem para quem acabou de entrar (a imagem vai anexada em `files`). */
export function welcomeView(input: {
  memberId: string;
  imageName: string;
  verifyChannelId: string | null;
  message: string | null;
  color: number;
}): View {
  return {
    components: [
      card(input.color, [
        gallery({ url: `attachment://${input.imageName}`, description: "Boas-vindas" }),
        text(
          [
            `## 👋 Bem-vindo(a), <@${input.memberId}>!`,
            input.verifyChannelId
              ? `Pra liberar o resto do servidor, passa em <#${input.verifyChannelId}> e confirma que você é gente de verdade. Leva uns 10 segundos.`
              : null,
            input.message,
          ]
            .filter(Boolean)
            .join("\n"),
        ),
      ]),
    ],
  };
}

/** Aviso no canal geral quando a pessoa termina a verificação. */
export function welcomeVerifiedView(memberId: string, color: number): View {
  return {
    components: [card(color, [withCharacter(`### 🎉 <@${memberId}> chegou!\nDá um oi pra galera.`, "nyx", "neutra")])],
  };
}

export function goodbyeView(username: string): View {
  return { components: [text(`-# 👋 **${username}** saiu do servidor.`)] };
}
