// /admin cupom ...
import type { ChatInputCommandInteraction, SlashCommandSubcommandGroupBuilder } from "discord.js";
import { MAX_COUPON_DAYS } from "../../../config/constants.js";
import type { CouponType } from "../../../generated/prisma/client.js";
import { ValidationError } from "../../../lib/errors.js";
import {
  couponSummary,
  createCoupon,
  deleteCoupon,
  listCoupons,
  setCouponActive,
} from "../../../modules/coupons/coupon.service.js";
import { parseBRL } from "../../../utils/money.js";
import { openView } from "../../respond.js";
import { couponListView } from "../../ui/admin.ui.js";
import { withNotice } from "../../ui/common.js";
import { readPrice } from "./admin.options.js";

export function buildCouponGroup(g: SlashCommandSubcommandGroupBuilder): SlashCommandSubcommandGroupBuilder {
  return g
    .setName("cupom")
    .setDescription("Gerenciar cupons de desconto")
    .addSubcommand((s) =>
      s
        .setName("criar")
        .setDescription("Cria um cupom de desconto")
        .addStringOption((o) =>
          o.setName("codigo").setDescription("Código que o cliente digita (ex.: BEMVINDO10)").setRequired(true).setMaxLength(20),
        )
        .addStringOption((o) =>
          o
            .setName("tipo")
            .setDescription("Tipo de desconto")
            .setRequired(true)
            .addChoices({ name: "Porcentagem (%)", value: "PERCENT" }, { name: "Valor fixo (R$)", value: "FIXED" }),
        )
        .addStringOption((o) =>
          o.setName("valor").setDescription("Porcentagem (ex.: 10) ou valor em reais (ex.: 5,00)").setRequired(true).setMaxLength(20),
        )
        .addStringOption((o) => o.setName("minimo").setDescription("Compra mínima para usar, ex.: 50,00").setMaxLength(20))
        .addIntegerOption((o) =>
          o.setName("usos").setDescription("Quantas vezes pode ser usado no total (vazio = ilimitado)").setMinValue(1).setMaxValue(100_000),
        )
        .addIntegerOption((o) =>
          o
            .setName("por_cliente")
            .setDescription("Usos por cliente (padrão 1; 0 = ilimitado)")
            .setMinValue(0)
            .setMaxValue(1000),
        )
        .addIntegerOption((o) =>
          o.setName("validade_dias").setDescription("Vale por quantos dias (vazio = sem validade)").setMinValue(1).setMaxValue(MAX_COUPON_DAYS),
        ),
    )
    .addSubcommand((s) => s.setName("listar").setDescription("Lista os cupons"))
    .addSubcommand((s) =>
      s
        .setName("status")
        .setDescription("Ativa ou desativa um cupom")
        .addStringOption((o) => o.setName("cupom").setDescription("Cupom").setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName("ativo").setDescription("Cupom ativo?").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("remover")
        .setDescription("Remove um cupom (pedidos antigos continuam com o histórico)")
        .addStringOption((o) => o.setName("cupom").setDescription("Cupom").setRequired(true).setAutocomplete(true)),
    );
}


function readValue(i: ChatInputCommandInteraction, type: CouponType): number {
  const raw = i.options.getString("valor", true).trim().replace("%", "");
  if (type === "PERCENT") {
    const value = Number(raw.replace(",", "."));
    if (!Number.isInteger(value)) throw new ValidationError("Para porcentagem, use um número inteiro de 1 a 100 (ex.: 10).");
    return value;
  }
  const cents = parseBRL(raw);
  if (cents === null) throw new ValidationError("Valor inválido. Exemplos: 5,00 · 10 · R$ 2,50");
  return cents;
}

export async function handleCoupon(i: ChatInputCommandInteraction): Promise<void> {
  const sub = i.options.getSubcommand();

  await openView(i, async () => {
    switch (sub) {
      case "criar": {
        const type = i.options.getString("tipo", true) as CouponType;
        const perClient = i.options.getInteger("por_cliente");
        const coupon = await createCoupon(
          {
            code: i.options.getString("codigo", true),
            type,
            value: readValue(i, type),
            minOrderCents: readPrice(i, "minimo") ?? 0,
            maxUses: i.options.getInteger("usos"),
            perUserLimit: perClient === null ? 1 : perClient === 0 ? null : perClient,
            validDays: i.options.getInteger("validade_dias"),
          },
          i.user.id,
        );
        return withNotice(couponListView(await listCoupons()), {
          kind: "success",
          text: `✅ Cupom **\`${coupon.code}\`** criado: ${couponSummary(coupon)}.\nOs clientes usam pelo botão **🎟️ Tenho um cupom** no carrinho.`,
        });
      }

      case "listar":
        return couponListView(await listCoupons());

      case "status": {
        const active = i.options.getBoolean("ativo", true);
        const coupon = await setCouponActive(i.options.getString("cupom", true), active, i.user.id);
        return withNotice(couponListView(await listCoupons()), {
          kind: "success",
          text: `${active ? "🟢" : "⚪"} Cupom **\`${coupon.code}\`** ${active ? "ativado" : "desativado"}.`,
        });
      }

      case "remover": {
        const coupon = await deleteCoupon(i.options.getString("cupom", true), i.user.id);
        return withNotice(couponListView(await listCoupons()), {
          kind: "success",
          text: `🗑️ Cupom **\`${coupon.code}\`** removido.`,
        });
      }

      default:
        throw new ValidationError("Subcomando desconhecido.");
    }
  });
}
