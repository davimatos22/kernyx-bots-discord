// Verificação de membros: botão do painel → captcha → código → cargo.
import { AttachmentBuilder, type ButtonInteraction, type GuildMember, type ModalSubmitInteraction } from "discord.js";
import { BusinessRuleError } from "../../lib/errors.js";
import { audit } from "../../modules/audit/audit.service.js";
import { AuditType } from "../../modules/audit/audit.types.js";
import { renderCaptchaPng } from "../../modules/security/captcha.js";
import { accountAgeDays, checkAnswer, isLocked, startChallenge } from "../../modules/security/verification.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { restoreFromBackup, restorePreview } from "../antinuke.js";
import { FIELD } from "../custom-ids.js";
import { backupPreviewView, backupResultView } from "../ui/backup.ui.js";
import { openView, type ViewInteraction } from "../respond.js";
import { isStaff, requireAdmin } from "../permissions.js";
import { afterVerification, grantVerifiedRole, reportSetupProblem, verificationSetupProblem } from "../security.js";
import type { ComponentHandler, View } from "../types.js";
import { withNotice } from "../ui/common.js";
import { captchaModal } from "../ui/modals.js";
import {
  accountTooNewView,
  alreadyVerifiedView,
  captchaView,
  setupProblemView,
  verificationLockedView,
  verificationPausedView,
  verifiedView,
} from "../ui/security.ui.js";

async function memberOf(i: ViewInteraction): Promise<GuildMember> {
  if (!i.guild) throw new BusinessRuleError("A verificação só funciona dentro do servidor.");
  return i.guild.members.fetch(i.user.id);
}

/**
 * Confere se a pessoa pode se verificar agora. Retorna uma tela de aviso
 * quando não pode, ou null quando está tudo certo.
 */
async function preCheck(i: ViewInteraction, member: GuildMember): Promise<View | null> {
  const settings = await getSettings();
  if (!settings.verifiedRoleId) throw new BusinessRuleError("A verificação ainda não foi configurada. Avise a equipe do servidor.");
  if (member.roles.cache.has(settings.verifiedRoleId)) return alreadyVerifiedView();
  if (isLocked(settings.verifyLockedUntil)) return verificationPausedView();

  // Confere antes do captcha se o bot consegue mesmo dar o cargo.
  const problem = verificationSetupProblem(member.guild, settings.verifiedRoleId);
  if (problem) {
    await reportSetupProblem(problem);
    return setupProblemView(problem, await isStaff(i));
  }

  const age = accountAgeDays(i.user.createdTimestamp);
  if (settings.verifyMinAccountDays > 0 && age < settings.verifyMinAccountDays) {
    await audit({
      type: AuditType.VerifyBlocked,
      actorId: i.user.id,
      targetType: "user",
      targetId: i.user.id,
      summary: `Conta de ${i.user.username} barrada: criada há ${age} dia(s) (mínimo ${settings.verifyMinAccountDays}).`,
    });
    return accountTooNewView(age, settings.verifyMinAccountDays);
  }
  return null;
}

/** Gera um captcha novo (com a imagem anexada). */
function challengeView(userId: string, attemptsLeft?: number): View {
  const challenge = startChallenge(userId);
  if (!challenge.ok) return verificationLockedView(new Date(challenge.lockedUntil));
  const image = new AttachmentBuilder(renderCaptchaPng(challenge.code), { name: "verificacao.png" });
  return { ...captchaView("verificacao.png", { attemptsLeft }), files: [image] };
}

export const verifyStart: ComponentHandler<ButtonInteraction> = (i) =>
  openView(i, async () => {
    const member = await memberOf(i);
    return (await preCheck(i, member)) ?? challengeView(i.user.id);
  });

/** Abre o formulário para digitar o código (precisa ser a primeira resposta). */
export const verifyAnswer: ComponentHandler<ButtonInteraction> = async (i) => {
  await i.showModal(captchaModal());
};

export const verifyAnswerSubmit: ComponentHandler<ModalSubmitInteraction> = (i) =>
  openView(i, async () => {
    const member = await memberOf(i);
    const blocked = await preCheck(i, member);
    if (blocked) return blocked;

    const result = checkAnswer(i.user.id, i.fields.getTextInputValue(FIELD.captcha));
    switch (result.status) {
      case "ok": {
        const { verifiedRoleId } = await getSettings();
        await grantVerifiedRole(member, verifiedRoleId!);
        await afterVerification(i.client, member);
        return verifiedView(verifiedRoleId!);
      }
      case "wrong":
        return withNotice(challengeView(i.user.id, result.attemptsLeft), {
          kind: "error",
          text: "❌ Código errado. Veja a nova imagem e tente de novo.",
        });
      case "expired":
        return withNotice(challengeView(i.user.id), {
          kind: "warning",
          text: "⌛ Esse código expirou. Use o código desta nova imagem.",
        });
      case "locked":
        await audit({
          type: AuditType.VerifyFailed,
          actorId: i.user.id,
          targetType: "user",
          targetId: i.user.id,
          summary: `${i.user.username} errou o captcha 3 vezes e vai esperar 5 minutos.`,
        });
        return verificationLockedView(new Date(result.lockedUntil));
    }
  });

// ---------------------------------------------------------------------
// Cópia de segurança: ver o que sumiu e restaurar (só administradores)
// ---------------------------------------------------------------------

export const backupPreview: ComponentHandler<ButtonInteraction> = async (i, [backupId = ""]) => {
  await requireAdmin(i);
  await openView(i, async () => {
    if (!i.guild) throw new BusinessRuleError("Use dentro do servidor.");
    const preview = await restorePreview(i.guild, backupId);
    if (!preview) throw new BusinessRuleError("Essa cópia não existe mais.");
    return backupPreviewView({
      backupId,
      createdAt: preview.backup.createdAt,
      roles: preview.missing.roles,
      channels: preview.missing.channels,
      totalRoles: preview.backup.snapshot.roles.length,
      totalChannels: preview.backup.snapshot.channels.length,
    });
  });
};

export const backupRestore: ComponentHandler<ButtonInteraction> = async (i, [backupId = ""]) => {
  await requireAdmin(i);
  await openView(i, async () => {
    if (!i.guild) throw new BusinessRuleError("Use dentro do servidor.");
    return backupResultView(await restoreFromBackup(i.guild, backupId, i.user.id));
  });
};
