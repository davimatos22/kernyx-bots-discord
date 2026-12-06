// Configurações da loja (só admin). Lidas direto do banco da loja; cada formulário vira um comando na fila.
import { getCurrentIntegration } from "../../modules/payments/integration.js";
import { maskPixKey } from "../../modules/payments/pix-key.js";
import { readSettings } from "../../modules/settings/settings.service.js";
import type { LoggedContext } from "../context.js";
import { html } from "../html.js";
import { send } from "../respond.js";
import { pageHead } from "../views/components.js";
import { icon } from "../views/icons.js";
import { layout } from "../views/layout.js";
import { settingsBody } from "../views/settings.js";
import { loadStore, storeFrame, viewerOf } from "./store-guard.js";

export async function settingsPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId, { needed: "admin" });
  const db = store.store.db;
  const readOnly = store.status.readOnly;
  const [settings, integration, directory] = await Promise.all([
    readSettings(db),
    getCurrentIntegration(db),
    readOnly ? Promise.resolve(null) : (ctx.deps.directory?.lookup(store.store) ?? Promise.resolve(null)),
  ]);
  const payment = {
    mode: settings.paymentMode,
    pixHint: settings.pixKey ? maskPixKey(settings.pixKey) : null,
    pixName: settings.pixMerchantName,
    pixCity: settings.pixMerchantCity,
    account: integration ? { name: integration.accountName, status: integration.status } : null,
  };
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Configurações`,
      ...storeFrame(store, "configuracoes"),
      body: readOnly
        ? html`${pageHead({ title: "Configurações" })}<div class="banner banner-warning">${icon("lock")}<span>Com o plano vencido ou a loja suspensa, as configurações não podem ser mudadas pelo painel.</span></div>`
        : settingsBody({ viewer: viewerOf(store), settings, directory, payment }),
    }),
  );
}
