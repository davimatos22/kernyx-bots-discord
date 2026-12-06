// Antes de qualquer leitura de uma loja: a loja existe (404), a pessoa é da equipe DELA, conferido no
// Discord (403), e tem o nível que a página pede (403). Nada da loja é lido antes disso.
import type { StaffLevel } from "../../modules/staff/staff-access.js";
import { levelAllows } from "../../modules/staff/staff-access.js";
import { forbidden, type LoggedContext, notFound, PainelError, type StoreContext } from "../context.js";
import { avatarUrl } from "../format.js";
import { storeStatus } from "../store-status.js";
import { findPainelStore } from "../stores.js";
import type { LayoutInput, NavItem } from "../views/layout.js";

export async function loadStore(
  ctx: LoggedContext,
  storeId: string,
  options: { needed?: StaffLevel; fresh?: boolean; write?: boolean } = {},
): Promise<StoreContext> {
  const store = findPainelStore(storeId);
  if (!store) throw notFound();
  const level = await ctx.deps.access.levelFor(ctx.session.discordUserId, store, { fresh: options.fresh });
  if (!level) throw forbidden("Você não é da equipe desta loja. Peça ao dono o cargo de administrador ou de suporte no servidor dela.");
  if (options.needed && !levelAllows(level, options.needed)) throw forbidden("Isso é só para os administradores da loja.");
  const status = await storeStatus(store, ctx.now);
  if (options.write && status.readOnly) {
    throw new PainelError(403, "Loja só para leitura", "Com o plano vencido ou a loja suspensa, o painel não aceita ações. Veja o aviso no topo da loja.");
  }
  return { ...ctx, store, level, status };
}

/** Seções da loja no menu, em grupos (cada nível vê o que pode usar), com as pendências ao lado. */
function storeNav(ctx: StoreContext): NavItem[] {
  const base = `/loja/${ctx.store.id}`;
  const items: (NavItem & { admin?: boolean; module?: string })[] = [
    { key: "visao", label: "Visão geral", href: base, icon: "home" },
    { key: "pedidos", label: "Pedidos", href: `${base}/pedidos`, icon: "receipt", module: "loja", count: ctx.status.counts.orders },
    { key: "clientes", label: "Clientes", href: `${base}/clientes`, icon: "users", module: "loja" },
    { key: "produtos", label: "Produtos", href: `${base}/produtos`, icon: "box", module: "loja", group: "Catálogo" },
    { key: "cupons", label: "Cupons", href: `${base}/cupons`, icon: "tag", admin: true, module: "loja", group: "Catálogo" },
    { key: "tickets", label: "Tickets", href: `${base}/tickets`, icon: "chat", module: "loja", group: "Atendimento", count: ctx.status.counts.tickets },
    { key: "avaliacoes", label: "Avaliações", href: `${base}/avaliacoes`, icon: "star", module: "loja", group: "Atendimento" },
    { key: "sorteios", label: "Sorteios e cópias", href: `${base}/sorteios`, icon: "gift", admin: true, group: "Loja" },
    { key: "registro", label: "Registro", href: `${base}/registro`, icon: "list", admin: true, group: "Loja" },
    { key: "seguranca", label: "Segurança", href: `${base}/seguranca`, icon: "shield", admin: true, module: "seguranca", group: "Loja" },
    { key: "configuracoes", label: "Configurações", href: `${base}/configuracoes`, icon: "gear", admin: true, module: "loja", group: "Loja" },
  ];
  return items.filter((i) => (!i.admin || ctx.level === "admin") && (!i.module || ctx.store.modules.includes(i.module)));
}

/** Quem está vendo (para os botões de ação). Loja só para leitura → sem botões. */
export function viewerOf(ctx: StoreContext, module: "kex" | "nyx" = "kex") {
  return {
    storeId: ctx.store.id,
    csrf: ctx.csrf,
    level: ctx.level,
    discordId: ctx.session.discordUserId,
    botOnline: ctx.status.bots.some((b) => b.product === module && b.online),
  };
}

export function userBox(ctx: LoggedContext): NonNullable<LayoutInput["user"]> {
  return { username: ctx.session.username, avatarUrl: avatarUrl(ctx.session.discordUserId, ctx.session.avatar), csrf: ctx.csrf };
}

/** Partes comuns da moldura de uma página de loja. */
export function storeFrame(ctx: StoreContext, active: string): Pick<LayoutInput, "user" | "store" | "nav" | "active" | "notices" | "plan"> {
  return {
    user: userBox(ctx),
    store: { id: ctx.store.id, name: ctx.store.name, levelLabel: ctx.level === "admin" ? "Administrador" : "Equipe" },
    nav: storeNav(ctx),
    active,
    notices: ctx.status.notices,
    plan: ctx.status.plan,
  };
}
