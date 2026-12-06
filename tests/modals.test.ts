// Monta todos os formulários (modals) e confere as regras do Discord:
// título até 45 caracteres, no máximo 5 campos e textos de ajuda até 100 caracteres.
import { describe, expect, it } from "vitest";
import {
  announceModal,
  blockCustomerModal,
  captchaModal,
  couponModal,
  deliveryContentModal,
  paymentClaimModal,
  productCreateModal,
  productDescriptionModal,
  productEditModal,
  productFileModal,
  productImageModal,
  productRoleModal,
  productVariantsModal,
  quantityModal,
  refundModal,
  reviewModal,
  searchModal,
  stockCountModal,
  stockKeysModal,
  pixKeyModal,
  storeMessagesModal,
  ticketModal,
} from "../src/discord/ui/modals.js";
import { rolePanelModal } from "../src/discord/ui/role-panel.ui.js";
import { activationGuildModal, activationNoteModal } from "../src/discord/ui/activation.ui.js";
import { storeSuspendModal } from "../src/discord/ui/stores.ui.js";
import { settingsSchema } from "../src/modules/settings/settings.definitions.js";

const long = (n: number) => "x".repeat(n);
const categories = Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, name: long(120) }));
const product = {
  id: "p1",
  name: long(80),
  description: long(2000),
  priceCents: 1999,
  imageUrl: "https://example.com/p.png",
  categoryId: "c1",
  stockCount: 10,
  deliveryType: "TEXT" as const,
  deliveryContent: long(3500),
};
const order = { id: "o1", code: "PED-7K3F9Q2M", totalCents: 999_999_99 };

const modals = {
  quantidade: quantityModal(product, 3),
  descrição: productDescriptionModal(product),
  conteúdo: deliveryContentModal(product),
  chaves: stockKeysModal(product),
  "mensagens da loja": storeMessagesModal({ ...settingsSchema.parse({}), storeDescription: long(2000) }),
  "chave PIX (nova)": pixKeyModal(settingsSchema.parse({})),
  "chave PIX (editar)": pixKeyModal({ pixKey: long(77), pixKeyType: "email", pixMerchantName: long(25), pixMerchantCity: long(15) }),
  "já paguei": paymentClaimModal(order),
  cupom: couponModal("checkout"),
  "ticket com pedido": ticketModal("PED-7K3F9Q2M", "o1"),
  "ticket sem pedido": ticketModal(),
  busca: searchModal(),
  "novo produto": productCreateModal(categories),
  "editar produto": productEditModal(product, categories),
  estoque: stockCountModal(product),
  arquivo: productFileModal(product),
  foto: productImageModal(product),
  "observação da ativação": activationNoteModal({ orderId: "o1", note: long(300) }),
  "servidor da ativação (novo)": activationGuildModal({ orderId: "o1", guildId: null }),
  "servidor da ativação (trocar)": activationGuildModal({ orderId: "o1", guildId: "99999999999999999999" }),
  "ticket de ativação": ticketModal("PED-7K3F9Q2M", "o1", "activation"),
  "suspender loja": storeSuspendModal({ id: `loja-${"x".repeat(25)}`, name: long(100) }),
  "foto (sem foto)": productImageModal({ ...product, imageUrl: null }),
  bloquear: blockCustomerModal("123456789012345678"),
  reembolso: refundModal(order),
  avaliação: reviewModal("o1", 5),
  anúncio: announceModal(product),
  captcha: captchaModal(),
  "cargo do produto": productRoleModal({ ...product, deliveryRoleId: "123456789012345678", roleDays: 30 }),
  "painel de cargos": rolePanelModal("123456789012345678"),
  variações: productVariantsModal(product, Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, name: long(120), priceCents: 999, variantOfId: i % 2 ? "p1" : null }))),
};

interface ModalJson {
  title: string;
  custom_id: string;
  components: { description?: string; component?: { options?: unknown[] } }[];
}

describe("formulários (modals)", () => {
  for (const [name, modal] of Object.entries(modals)) {
    it(name, () => {
      const json = modal.toJSON() as unknown as ModalJson;
      expect(json.title.length, "título").toBeLessThanOrEqual(45);
      expect(json.custom_id.length, "identificador").toBeLessThanOrEqual(100);
      expect(json.components.length, "campos").toBeGreaterThan(0);
      expect(json.components.length, "campos").toBeLessThanOrEqual(5);
      for (const label of json.components) {
        expect((label.description ?? "").length, "texto de ajuda").toBeLessThanOrEqual(100);
        expect((label.component?.options ?? []).length, "opções do menu").toBeLessThanOrEqual(25);
      }
    });
  }
});
