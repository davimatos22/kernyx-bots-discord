// Dados de exemplo da prévia do painel (npm run painel:previa). Só em schemas de teste: nunca no banco de
// verdade. Cada loja mostra um estado: a central (operador), a "Loja do João" (cheia, listas longas e nomes
// compridos, Nyx parada), uma loja vazia (recém-criada, bot nunca ligou) e uma vencida (só leitura).
import type { PrismaClient } from "../../generated/prisma/client.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Sorteio previsível (a prévia sai igual toda vez). */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

export const PEOPLE = {
  admin: { id: "300000000000000101", username: "ana.admin" },
  staff: { id: "300000000000000102", username: "bia.suporte" },
  operator: { id: "300000000000000103", username: "davi" },
} as const;

export async function clearSchema(db: PrismaClient): Promise<void> {
  const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
  if (tables.length) await db.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

async function setting(db: PrismaClient, key: string, value: unknown): Promise<void> {
  await db.setting.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
}

async function heartbeat(db: PrismaClient, appId: string, product: "kex" | "nyx", at: Date): Promise<void> {
  await setting(db, `heartbeat:${appId}`, { product, at: at.toISOString() });
}

const CUSTOMERS = [
  "marcos.dev", "luiza_", "pedrinho77", "ana.b", "tiago", "carol.games", "rafa_", "teteu", "joaozinho", "mari_games",
  "bruno.pvp", "duda", "felipe_rj", "gabi", "henrique.sp", "isa", "jp_", "kaique", "leo.br", "nanda",
  "comprador_com_um_nome_de_usuario_bem_comprido_2026", "otavio", "paulinha", "quezia", "rodrigo", "sabrina", "thiago.m", "ursula", "vini", "wesley",
];

const SHOP_PRODUCTS = [
  { name: "VIP Ouro · 30 dias", price: 2990, delivery: "ROLE", stock: "UNLIMITED", category: "VIP" },
  { name: "VIP Ouro · 90 dias", price: 7990, delivery: "ROLE", stock: "UNLIMITED", category: "VIP" },
  { name: "Pacote 1.000 moedas", price: 1990, delivery: "MANUAL", stock: "UNLIMITED", category: "Moedas" },
  { name: "Chave Steam aleatória", price: 1990, delivery: "KEY", stock: "ITEMS", category: "Jogos" },
  { name: "Skin exclusiva Neon", price: 1490, delivery: "TEXT", stock: "COUNTER", category: "Jogos" },
  { name: "Cargo Apoiador", price: 990, delivery: "ROLE", stock: "UNLIMITED", category: "VIP" },
  {
    name: "Pacote de boas-vindas com cargo VIP, 1.000 moedas e acesso ao canal secreto por 30 dias",
    price: 4990,
    delivery: "MANUAL",
    stock: "UNLIMITED",
    category: "Moedas",
  },
  { name: "Link do mapa personalizado", price: 590, delivery: "LINK", stock: "UNLIMITED", category: "Jogos" },
  { name: "Arquivo de configuração", price: 790, delivery: "FILE", stock: "UNLIMITED", category: "Jogos" },
] as const;

const STATUSES = ["DELIVERED", "DELIVERED", "DELIVERED", "DELIVERED", "PAID", "WAITING_PAYMENT", "PENDING", "EXPIRED", "DELIVERED", "REFUNDED", "CANCELLED"] as const;

/** Loja cheia: pedidos de 35 dias, clientes, estoque, cupons, tickets, avaliações, registro, Nyx. Usada pela prévia e pelo teste visual. */
export async function seedBusyStore(db: PrismaClient, options: { seed: number; orders: number; now: Date; codePrefix: string }): Promise<void> {
  const rnd = random(options.seed);
  const { now } = options;
  const categories = new Map<string, string>();
  for (const [i, name] of ["VIP", "Moedas", "Jogos"].entries()) {
    categories.set(name, (await db.category.create({ data: { name, position: i, description: name === "VIP" ? "Cargos com prazo" : null } })).id);
  }
  await db.category.create({ data: { name: "Antigos (escondida)", active: false, position: 9 } });

  const products = [];
  for (const p of SHOP_PRODUCTS) {
    products.push(
      await db.product.create({
        data: {
          name: p.name,
          priceCents: p.price,
          categoryId: categories.get(p.category)!,
          deliveryType: p.delivery,
          stockMode: p.stock,
          stockCount: p.stock === "COUNTER" ? 3 : 0,
          deliveryContent: p.delivery === "TEXT" ? "CONTEUDO-SECRETO-DE-EXEMPLO" : p.delivery === "LINK" ? "https://exemplo.test/segredo" : null,
          deliveryRoleId: p.delivery === "ROLE" ? "500000000000000001" : null,
          roleDays: p.name.includes("90") ? 90 : p.name.includes("30") ? 30 : null,
          description: p.name.length > 60 ? "Tudo o que um membro novo precisa para começar, num pacote só." : null,
          active: true,
          promoPriceCents: p.name === "Cargo Apoiador" ? 790 : null,
          promoEndsAt: p.name === "Cargo Apoiador" ? new Date(now.getTime() + 20 * HOUR) : null,
        },
      }),
    );
  }
  await db.product.update({ where: { id: products[1]!.id }, data: { variantOfId: products[0]!.id } });
  const parked = await db.product.create({
    data: { name: "Produto parado (sem conteúdo)", priceCents: 990, categoryId: categories.get("Jogos")!, deliveryType: "TEXT", stockMode: "UNLIMITED", active: false },
  });
  void parked;
  const keyProduct = products.find((p) => p.deliveryType === "KEY")!;
  for (let i = 0; i < 6; i++) {
    await db.stockItem.create({ data: { productId: keyProduct.id, content: `STEAM-${String(1000 + i)}-ABCD-EFGH-${String(9000 + i)}`, status: i < 2 ? "AVAILABLE" : "SOLD" } });
  }
  await db.stockMovement.create({ data: { productId: keyProduct.id, type: "RESTOCK", quantity: 6, reason: "Chaves adicionadas", actorId: PEOPLE.admin.id } });

  const users = [];
  for (const [i, username] of CUSTOMERS.entries()) {
    users.push(
      await db.user.create({
        data: { discordId: String(200000000000000100n + BigInt(i)), username, blockedAt: username === "otavio" ? new Date(now.getTime() - 5 * DAY) : null },
      }),
    );
  }
  for (const [code, type, value, extra] of [
    ["BEMVINDO10", "PERCENT", 10, { maxUses: 100, usesCount: 31 }],
    ["FRETE5", "FIXED", 500, { active: false }],
    ["BLACKFRIDAY", "PERCENT", 25, { expiresAt: new Date(now.getTime() - 2 * DAY) }],
    ["VIP20", "PERCENT", 20, { minOrderCents: 3000, perUserLimit: null }],
  ] as const) {
    await db.coupon.create({ data: { code, type, value, ...extra } });
  }

  const orders = [];
  for (let i = 0; i < options.orders; i++) {
    const product = products[Math.floor(rnd() * products.length)]!;
    const user = users[Math.floor(rnd() * users.length)]!;
    // Os 4 primeiros são recentes (para as pendências da visão geral); os outros, espalhados em 34 dias.
    const createdAt = i < 4 ? new Date(now.getTime() - (i + 1) * 40 * 60_000) : new Date(now.getTime() - rnd() * 34 * DAY);
    const status = i < 4 ? (["WAITING_PAYMENT", "WAITING_PAYMENT", "PAID", "PENDING"] as const)[i]! : STATUSES[Math.floor(rnd() * STATUSES.length)]!;
    const quantity = rnd() < 0.15 ? 2 : 1;
    const subtotal = product.priceCents * quantity;
    const coupon = rnd() < 0.12 ? "BEMVINDO10" : null;
    const discount = coupon ? Math.round(subtotal * 0.1) : 0;
    const paid = status === "PAID" || status === "DELIVERED" || status === "REFUNDED";
    orders.push(
      await db.order.create({
        data: {
          code: `${options.codePrefix}${String(1000 + i)}`,
          userId: user.id,
          customerName: user.username,
          status,
          subtotalCents: subtotal,
          discountCents: discount,
          totalCents: subtotal - discount,
          couponCode: coupon,
          createdAt,
          expiresAt: new Date(createdAt.getTime() + 3 * HOUR),
          paidAt: paid ? new Date(createdAt.getTime() + 10 * 60_000) : null,
          deliveredAt: status === "DELIVERED" ? new Date(createdAt.getTime() + 15 * 60_000) : null,
          refundedAt: status === "REFUNDED" ? new Date(createdAt.getTime() + DAY) : null,
          paymentClaimedAt: status === "WAITING_PAYMENT" ? new Date(now.getTime() - (i + 1) * 30 * 60_000) : null,
          payerName: status === "WAITING_PAYMENT" ? "MARIA S SOUZA" : null,
          items: {
            create: [
              {
                productId: product.id,
                productName: product.name,
                unitPriceCents: product.priceCents,
                quantity,
                totalCents: subtotal,
                deliveryType: product.deliveryType,
                deliverySnapshot: product.deliveryType === "TEXT" ? "CONTEUDO-SECRETO-DE-EXEMPLO" : null,
              },
            ],
          },
        },
      }),
    );
  }
  for (const order of orders.slice(0, 40)) {
    await db.auditLog.create({
      data: { type: "order.created", actorId: "system", targetType: "order", targetId: order.id, data: { summary: `Pedido ${order.code} criado por ${order.customerName}.` }, createdAt: order.createdAt },
    });
  }
  for (const [i, summary] of [
    "Produto \"VIP Ouro · 30 dias\" alterado.",
    "Estoque de \"Skin exclusiva Neon\" definido para 3 unidade(s).",
    "Cupom BEMVINDO10 criado — 10% de desconto.",
    "Configurações atualizadas: canais.",
    "Chave PIX da loja alterada para 5299•••4725 (Loja do Joao, Sao Paulo).",
  ].entries()) {
    await db.auditLog.create({ data: { type: "settings.updated", actorId: PEOPLE.admin.id, targetType: "settings", targetId: "x", data: { summary }, createdAt: new Date(now.getTime() - (i + 1) * 5 * HOUR) } });
  }

  const delivered = orders.filter((o) => o.status === "DELIVERED");
  for (const [i, order] of delivered.slice(0, 45).entries()) {
    await db.review.create({
      data: {
        orderId: order.id,
        userId: order.userId,
        rating: [5, 5, 4, 5, 3, 5, 4, 2, 5, 1][i % 10]!,
        comment: i % 3 === 0 ? (i % 2 ? "Chegou na hora, recomendo demais!" : "Demorou um pouco, mas o suporte resolveu.") : null,
        hidden: i === 9,
        createdAt: new Date(order.createdAt.getTime() + HOUR),
      },
    });
  }

  for (const [i, order] of orders.slice(0, 13).entries()) {
    const open = i < 3;
    const ticket = await db.ticket.create({
      data: {
        userId: order.userId,
        orderId: i % 2 ? order.id : null,
        reason: ["payment", "delivery", "other", "product"][i % 4]!,
        description:
          i === 0
            ? "Paguei faz uma hora pelo PIX e ainda não recebi nada. Já mandei o comprovante no canal do pedido, podem conferir por favor? Obrigado!"
            : "Dúvida sobre a entrega.",
        status: open ? "OPEN" : "CLOSED",
        claimedBy: i === 1 ? PEOPLE.staff.id : null,
        createdAt: new Date(now.getTime() - (i + 1) * 7 * HOUR),
        closedAt: open ? null : new Date(now.getTime() - (i + 1) * 6 * HOUR),
        closedBy: open ? null : PEOPLE.staff.id,
      },
    });
    if (!open && i % 2 === 0) {
      await db.ticketTranscript.create({
        data: {
          ticketId: ticket.id,
          messages: 3,
          content: `Ticket #${String(ticket.number).padStart(4, "0")}\nCliente: ${order.customerName}\n------------------------------------------------------------\n[10:02] ${order.customerName}: oi, paguei e não chegou\n[10:05] bia.suporte: oi! já vou conferir\n[10:09] bia.suporte: pronto, entregue. obrigada!`,
          expiresAt: new Date(now.getTime() + 80 * DAY),
        },
      });
    }
  }

  await db.giveaway.create({ data: { channelId: "600000000000000002", prize: "VIP Ouro · 30 dias", winnersCount: 2, endsAt: new Date(now.getTime() + 2 * DAY), createdBy: PEOPLE.admin.id, winnerIds: [] } });
  await db.giveaway.create({
    data: { channelId: "600000000000000002", prize: "Pacote 1.000 moedas", winnersCount: 1, endsAt: new Date(now.getTime() - 3 * DAY), endedAt: new Date(now.getTime() - 3 * DAY), createdBy: PEOPLE.admin.id, winnerIds: [users[0]!.discordId] },
  });
  for (let i = 0; i < 3; i++) {
    await db.serverBackup.create({ data: { createdBy: i ? "system" : PEOPLE.admin.id, roles: 18, channels: 34, data: {}, createdAt: new Date(now.getTime() - i * DAY - HOUR) } });
  }
  const modTypes = ["AUTOMOD", "AUTOMOD", "WARN", "TIMEOUT", "AUTOMOD", "KICK", "BAN", "AUTOMOD"] as const;
  for (let i = 0; i < 16; i++) {
    const target = users[(i * 7) % users.length]!;
    await db.modAction.create({
      data: {
        targetId: target.discordId,
        targetName: target.username,
        moderatorId: modTypes[i % modTypes.length] === "AUTOMOD" ? "system" : PEOPLE.admin.id,
        type: modTypes[i % modTypes.length]!,
        reason: i % 2 ? "Link de golpe (Nitro grátis)" : "Flood",
        durationMinutes: modTypes[i % modTypes.length] === "TIMEOUT" ? 60 : null,
        createdAt: new Date(now.getTime() - i * 9 * HOUR),
      },
    });
  }
  for (let i = 0; i < 25; i++) {
    await db.auditLog.create({
      data: { type: i % 5 === 0 ? "verify.failed" : "verify.passed", actorId: "system", targetType: "member", targetId: String(i), data: { summary: i % 5 === 0 ? "Errou o captcha da verificação." : "Membro verificado." }, createdAt: new Date(now.getTime() - i * 5 * HOUR) },
    });
  }
  await db.roleGrant.create({ data: { userId: users[0]!.id, roleId: "500000000000000001", productId: products[0]!.id, expiresAt: new Date(now.getTime() + 12 * DAY), appliedAt: now } });

  for (const [key, value] of Object.entries({
    storeTitle: "Loja do João",
    storeDescription: "Escolhe o que quiser, paga no PIX e recebe aqui mesmo no Discord.",
    storeColor: "#22D3EE",
    pixKey: "52998224725",
    pixKeyType: "cpf",
    pixMerchantName: "Loja do Joao",
    pixMerchantCity: "Sao Paulo",
    logChannelId: "600000000000000005",
    storeChannelId: "600000000000000002",
    supportRoleId: "500000000000000002",
    ticketCategoryId: "600000000000000004",
    automodEnabled: true,
    serverLogChannelId: "600000000000000005",
  })) {
    await setting(db, key, value);
  }
}

export interface PreviewStores {
  central: PrismaClient;
  joao: PrismaClient;
  vazia: PrismaClient;
  vencida: PrismaClient;
}

/** Preenche as quatro lojas da prévia (apaga tudo antes). */
export async function seedPreview(dbs: PreviewStores, now = new Date()): Promise<void> {
  for (const db of Object.values(dbs)) await clearSchema(db);

  // Central do Kernyx: planos, ativações, bots ligados.
  await seedBusyStore(dbs.central, { seed: 7, orders: 60, now, codePrefix: "PED-K" });
  await heartbeat(dbs.central, "100000000000000000", "kex", now);
  await heartbeat(dbs.central, "100000000000000009", "nyx", now);
  const buyer = await dbs.central.user.create({ data: { discordId: "200000000000000777", username: "novo_cliente" } });
  const plan = await dbs.central.product.findFirstOrThrow({ where: { deliveryType: "ROLE" } });
  for (const [i, hours] of [50, 80].entries()) {
    const paidAt = new Date(now.getTime() - hours * HOUR);
    const order = await dbs.central.order.create({
      data: {
        code: `PED-PLANO${i + 1}`,
        userId: buyer.id,
        customerName: buyer.username,
        status: "DELIVERED",
        subtotalCents: 2990,
        totalCents: 2990,
        expiresAt: paidAt,
        paidAt,
        items: { create: [{ productId: plan.id, productName: "Plano Kex 30 dias", unitPriceCents: 2990, quantity: 1, totalCents: 2990, deliveryType: "ROLE" }] },
      },
    });
    await dbs.central.planActivation.create({
      data: { orderId: order.id, startsAt: paidAt, dueAt: new Date(paidAt.getTime() + 72 * HOUR), note: i ? null : "Esperando o ID do servidor", status: i ? "IN_PROGRESS" : "WAITING" },
    });
  }

  // Planos dos donos na central (cargos com prazo): a ficha da central mostra o mesmo prazo que a loja.
  const roles = { kex: "600000000000000101", nyx: "600000000000000102" };
  await setting(dbs.central, "licenseRoleIds", { kex: [roles.kex], nyx: [roles.nyx] });
  for (const [discordId, username, grants] of [
    ["300000000000000301", "joao.dono", [["kex", 3], ["nyx", 20]]],
    ["300000000000000302", "dono.nova", [["kex", 6]]],
    ["300000000000000303", "dono.vencida", [["kex", -10]]],
  ] as const) {
    const owner = await dbs.central.user.upsert({ where: { discordId }, create: { discordId, username }, update: {} });
    for (const [product, days] of grants) {
      await dbs.central.roleGrant.create({
        data: { userId: owner.id, roleId: roles[product], productId: plan.id, expiresAt: new Date(now.getTime() + days * DAY), appliedAt: now },
      });
    }
  }

  // Loja do João: cheia, Nyx parada há 3 h, plano vencendo em 3 dias.
  await seedBusyStore(dbs.joao, { seed: 42, orders: 320, now, codePrefix: "PED-" });
  await heartbeat(dbs.joao, "100000000000000888", "kex", now);
  await heartbeat(dbs.joao, "100000000000000889", "nyx", new Date(now.getTime() - 3 * HOUR));
  await setting(dbs.joao, "licenses", { kex: new Date(now.getTime() + 3 * DAY).toISOString(), nyx: new Date(now.getTime() + 20 * DAY).toISOString(), updatedAt: now.toISOString() });

  // Loja nova: nada cadastrado, bot nunca ligou, em teste grátis.
  await setting(dbs.vazia, "licenses", { kex: new Date(now.getTime() + 6 * DAY).toISOString(), updatedAt: now.toISOString() });

  // Loja vencida: só leitura, bot parado há 2 dias.
  await seedBusyStore(dbs.vencida, { seed: 3, orders: 25, now, codePrefix: "PED-V" });
  await heartbeat(dbs.vencida, "100000000000000777", "kex", new Date(now.getTime() - 2 * DAY));
  await setting(dbs.vencida, "licenses", { kex: new Date(now.getTime() - 10 * DAY).toISOString(), updatedAt: now.toISOString() });
}
