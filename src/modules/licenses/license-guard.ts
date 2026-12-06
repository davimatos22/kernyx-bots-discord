// Licença deste bot, lida das configurações (escritas pela central do Kernyx).
import { env } from "../../config/env.js";
import { BusinessRuleError } from "../../lib/errors.js";
import { getSettings } from "../settings/settings.service.js";
import { licenseAllows, licenseStatus, type LicensedProduct, type LicenseStatus } from "./license.js";

export async function currentLicense(product: LicensedProduct, now = new Date()): Promise<LicenseStatus> {
  const { licenses } = await getSettings();
  return licenseStatus(product, licenses, env.LICENSE_ENFORCED, now);
}

/** true quando o bot pode funcionar normalmente (sem controle de licença, sempre). */
export async function isLicensed(product: LicensedProduct): Promise<boolean> {
  return licenseAllows(await currentLicense(product));
}

/** Para compras novas com a licença vencida ou a loja suspensa. Pedidos já criados continuam normalmente. */
export async function assertLicensed(product: LicensedProduct): Promise<void> {
  const status = await currentLicense(product);
  if (status.state === "suspended") {
    throw new BusinessRuleError(
      "🚫 Esta loja está suspensa e não aceita pedidos novos no momento. Pedidos já pagos continuam valendo: veja em `/meus-pedidos`.",
    );
  }
  if (!licenseAllows(status)) {
    throw new BusinessRuleError("😴 A loja está pausada no momento. Volta daqui a pouco ou chama a equipe do servidor.");
  }
}
