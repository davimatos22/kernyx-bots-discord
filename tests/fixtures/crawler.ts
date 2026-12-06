// "Robô clicador": usa cada comando do bot e clica em cada botão, menu e formulário que aparece,
// como pessoas de verdade fariam, no Discord simulado (fake-discord.ts).
// Anota tudo o que deu errado: erro inesperado, botão sem resposta, botão que não existe mais
// e telas fora dos limites do Discord.
import type { Client } from "discord.js";
import { ChannelType } from "discord.js";
import { type FakeDiscord, type FakeMessage, type InteractionRecord, type Modal, snowflake } from "./fake-discord.js";

type Json = Record<string, unknown>;

export interface Problem {
  where: string;
  actor: string;
  problem: string;
}

interface Clickable {
  actor: string;
  messageId: string;
  component: Json;
  /** A mensagem como estava quando o botão apareceu (a pessoa pode ter a tela antiga aberta). */
  snapshot: FakeMessage;
}

const ACTOR_NAMES: Record<string, string> = {};

/** Ações que estragam o que existe (apagar, cancelar, recusar...): ficam para o fim de cada rodada. */
const DESTRUCTIVE = /(yes|remove|clear|disconnect|cancel|refund|reject|block|close|suspend|reinstate|restore|delete|:no$|^pay:no)/;
/** Ações que levam a compra adiante (fechar o pedido, "já paguei"): depois de explorar a tela atual. */
const COMMIT = /^(cart:confirm|cart:checkout|cart:buy|order:paid)$/;

export class Crawler {
  readonly problems: Problem[] = [];
  readonly visited = new Map<string, number>(); // "área:ação" → vezes
  readonly screens = new Map<string, Json[]>(); // assinatura → componentes (para validar no Discord de verdade)
  interactions = 0;
  private seen = new Set<string>();
  private perKey = new Map<string, number>();
  private queue: Clickable[] = [];
  private commit: Clickable[] = [];
  private late: Clickable[] = [];
  private pending: Promise<unknown>[] = [];

  constructor(
    readonly fake: FakeDiscord,
    readonly client: Client,
    readonly handle: (interaction: unknown) => Promise<void>,
    readonly options: {
      maxPerKey?: number;
      maxInteractions?: number;
      errors: () => string[];
      /** Valores que dependem do banco (ex.: um cupom que existe). */
      fieldValue?: (fieldId: string) => Promise<string | undefined>;
    } = { errors: () => [] },
  ) {
    ACTOR_NAMES[fake.ownerId] = "dono";
    ACTOR_NAMES[fake.staffId] = "equipe";
    ACTOR_NAMES[fake.customerId] = "cliente";
    ACTOR_NAMES[fake.customer2Id] = "cliente2";
    client.on("interactionCreate", (interaction) => {
      this.pending.push(this.handle(interaction));
    });
  }

  name(userId: string): string {
    return ACTOR_NAMES[userId] ?? userId;
  }

  /** Espera a interação terminar (e o que ela deixou rodando em segundo plano). */
  private async settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      const batch = this.pending.splice(0);
      await Promise.allSettled(batch);
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  }

  private async dispatch(raw: Json, where: string, actor: string, expectReply = true): Promise<InteractionRecord> {
    const before = this.options.errors().length;
    this.interactions += 1;
    (this.client.actions as unknown as { InteractionCreate: { handle(data: Json): void } }).InteractionCreate.handle(raw);
    await this.settle();
    const rec = this.fake.interactions.get(raw.token as string)!;
    const errors = this.options.errors().slice(before);
    for (const error of errors) this.problems.push({ where, actor: this.name(actor), problem: `erro inesperado: ${error}` });
    if (expectReply && rec.callbacks.length === 0) this.problems.push({ where, actor: this.name(actor), problem: "ficou sem resposta (no Discord: 'a interação falhou')" });
    for (const message of rec.messages) {
      const text = JSON.stringify(message.components) + message.content;
      if (text.includes("Algo deu errado") && errors.length === 0) this.problems.push({ where, actor: this.name(actor), problem: "mostrou 'Algo deu errado'" });
      if (text.includes("Este botão não está mais disponível")) this.problems.push({ where, actor: this.name(actor), problem: "botão sem função (router)" });
      if (text.includes("Este bot só funciona no servidor da loja")) this.problems.push({ where, actor: this.name(actor), problem: "bloqueado: 'só funciona no servidor da loja'" });
      this.checkLimits(message, where, actor);
    }
    if (rec.modal) this.checkModal(rec.modal, where, actor);
    // KX_DEBUG=cart: (por exemplo) mostra no terminal o que cada clique com esse texto respondeu.
    if (process.env.KX_DEBUG && where.includes(process.env.KX_DEBUG)) {
      const ids = rec.messages.flatMap((m) => [...walk(m.components)].map((c) => c.custom_id).filter(Boolean));
      const texts = rec.messages
        .flatMap((m) => [m.content, ...[...walk(m.components)].filter((c) => c.type === 10).map((c) => String(c.content).slice(0, 160))])
        .filter(Boolean);
      const modal = rec.modal ? ` · formulário ${rec.modal.custom_id}` : "";
      process.stderr.write(`🔎 [${this.name(actor)}] ${where} → respostas ${rec.callbacks.map((c) => c.type).join(",")} · botões ${ids.join(" ")} · ${texts.join(" / ")}${modal}\n`);
    }
    this.collect();
    return rec;
  }

  // ---------------------------------------------------------------
  // Comandos
  // ---------------------------------------------------------------

  async command(actor: string, channelId: string, name: string, options: Json[] = [], resolved: Json = {}): Promise<InteractionRecord> {
    const token = `cmd-${snowflake()}`;
    const raw = {
      ...this.fake.interactionBase(actor, channelId, token),
      type: 2,
      data: { id: snowflake(), name, type: 1, options, resolved, guild_id: this.fake.guildId },
    };
    const where = `/${name} ${describeOptions(options)}`.trim();
    this.visited.set(`/${name}`, (this.visited.get(`/${name}`) ?? 0) + 1);
    const rec = await this.dispatch(raw, where, actor);
    if (rec.modal) await this.submitModals(actor, rec.modal);
    return rec;
  }

  /** Autocomplete: o que o Discord mostra enquanto a pessoa digita. */
  async autocomplete(actor: string, channelId: string, name: string, options: Json[]): Promise<{ name: string; value: string }[]> {
    const token = `auto-${snowflake()}`;
    const raw = {
      ...this.fake.interactionBase(actor, channelId, token),
      type: 4,
      data: { id: snowflake(), name, type: 1, options, guild_id: this.fake.guildId },
    };
    const rec = await this.dispatch(raw, `/${name} (autocomplete)`, actor);
    const choices = (rec.callbacks.find((c) => c.type === 8)?.data?.choices as { name: string; value: string }[]) ?? [];
    return choices;
  }

  // ---------------------------------------------------------------
  // Botões, menus e formulários
  // ---------------------------------------------------------------

  /** Anota os botões e menus de todas as mensagens que as pessoas enxergam. */
  collect(): void {
    for (const message of this.fake.messages.values()) {
      const actors = message.visibleTo
        ? [message.visibleTo]
        : message.dmOf
          ? [message.dmOf]
          : [this.fake.ownerId, this.fake.customerId];
      // A mesma tela em outro estado (ex.: o carrinho com outros produtos) pode ser clicada de novo.
      const state = hash(JSON.stringify(message.components));
      for (const component of walk(message.components)) {
        if (component.type !== 2 && component.type !== 3) continue;
        if (component.disabled || !component.custom_id) continue;
        for (const actor of actors) {
          const id = `${actor}|${component.custom_id}|${message.id}|${state}`;
          if (this.seen.has(id)) continue;
          const key = keyOf(component.custom_id as string);
          const count = this.perKey.get(`${actor}|${key}`) ?? 0;
          if (count >= (this.options.maxPerKey ?? 4)) continue;
          this.seen.add(id);
          this.perKey.set(`${actor}|${key}`, count + 1);
          const list = DESTRUCTIVE.test(key) ? this.late : COMMIT.test(key) ? this.commit : this.queue;
          list.push({ actor, messageId: message.id, component, snapshot: structuredClone(message) });
        }
      }
    }
  }

  /**
   * Clica em tudo o que aparecer, até acabar. As ações destrutivas (apagar, cancelar, bloquear...)
   * só entram com `destructive: true`, no fim de cada rodada, para não estragar o resto do teste.
   * `actors` limita a quem clica (ex.: só o cliente, antes de a equipe mexer nos produtos).
   */
  async crawl(options: { destructive?: boolean; actors?: string[] } = {}): Promise<void> {
    const max = this.options.maxInteractions ?? 4000;
    const allowed = (item: Clickable) => !options.actors || options.actors.includes(item.actor);
    const take = (list: Clickable[]) => {
      const index = list.findIndex(allowed);
      return index === -1 ? undefined : list.splice(index, 1)[0];
    };
    while (this.interactions < max) {
      const next = take(this.queue) ?? take(this.commit) ?? (options.destructive ? take(this.late) : undefined);
      if (!next) break;
      const live = this.fake.messages.get(next.messageId);
      if (!live) continue; // a mensagem foi apagada no caminho
      // Se a tela mudou, a pessoa clica na tela como ela estava (outra mensagem aberta com a tela antiga).
      const message = walk(live.components).some((c) => c.custom_id === next.component.custom_id) ? live : next.snapshot;
      if (next.component.type === 2) await this.click(next.actor, message, next.component);
      else await this.select(next.actor, message, next.component);
    }
  }

  async click(actor: string, message: FakeMessage, component: Json): Promise<InteractionRecord> {
    const token = `btn-${snowflake()}`;
    this.fake.sourceMessage.set(token, message.id);
    const raw = {
      ...this.fake.interactionBase(actor, message.channel_id, token),
      type: 3,
      message,
      data: { custom_id: component.custom_id, component_type: 2 },
    };
    const key = keyOf(component.custom_id as string);
    this.visited.set(key, (this.visited.get(key) ?? 0) + 1);
    const rec = await this.dispatch(raw, `botão ${component.custom_id} (${component.label ?? ""})`, actor);
    if (rec.modal) await this.submitModals(actor, rec.modal, message);
    return rec;
  }

  async select(actor: string, message: FakeMessage, component: Json): Promise<void> {
    const options = (component.options as Json[]) ?? [];
    if (options.length === 0) return;
    // Primeira e última opção (cobre listas com "ver mais" e escolhas diferentes).
    const picks = [...new Set([options[0], options[options.length - 1]])];
    for (const option of picks) {
      const current = this.fake.messages.get(message.id);
      if (!current) return;
      const shown = walk(current.components).some((c) => c.custom_id === component.custom_id) ? current : message;
      const token = `sel-${snowflake()}`;
      this.fake.sourceMessage.set(token, message.id);
      const raw = {
        ...this.fake.interactionBase(actor, message.channel_id, token),
        type: 3,
        message: shown,
        data: { custom_id: component.custom_id, component_type: 3, values: [option!.value] },
      };
      const key = keyOf(component.custom_id as string);
      this.visited.set(key, (this.visited.get(key) ?? 0) + 1);
      const rec = await this.dispatch(raw, `menu ${component.custom_id} = ${option!.label}`, actor);
      if (rec.modal) await this.submitModals(actor, rec.modal, shown);
    }
  }

  /** Preenche o formulário duas vezes: com dados válidos e com dados errados (que devem ser recusados com educação). */
  async submitModals(actor: string, modal: Modal, from?: FakeMessage): Promise<void> {
    await this.submitModal(actor, modal, from, "valid");
    await this.submitModal(actor, modal, from, "invalid");
  }

  async submitModal(actor: string, modal: Modal, from: FakeMessage | undefined, mode: "valid" | "invalid"): Promise<InteractionRecord> {
    const token = `mdl-${snowflake()}`;
    if (from) this.fake.sourceMessage.set(token, from.id);
    const resolved: { channels: Json; roles: Json; attachments: Json } = { channels: {}, roles: {}, attachments: {} };
    const components: Json[] = [];
    for (const top of modal.components) {
      const inner = top.type === 18 ? (top.component as Json) : top.type === 1 ? ((top.components as Json[])[0] as Json) : null;
      if (!inner) continue;
      const answer = await this.answer(inner, mode, resolved);
      if (answer === null) continue;
      components.push(top.type === 18 ? { type: 18, id: top.id ?? 0, component: answer } : { type: 1, components: [answer] });
    }
    const channelId = from?.channel_id ?? this.fake.textChannels()[0]!.id as string;
    const raw = {
      ...this.fake.interactionBase(actor, channelId, token),
      type: 5,
      ...(from ? { message: this.fake.messages.get(from.id) ?? from } : {}),
      data: { custom_id: modal.custom_id, components, resolved },
    };
    const key = keyOf(modal.custom_id);
    this.visited.set(`${key} (formulário)`, (this.visited.get(`${key} (formulário)`) ?? 0) + 1);
    return this.dispatch(raw, `formulário ${modal.custom_id} (${mode === "valid" ? "dados certos" : "dados errados"})`, actor);
  }

  /** Resposta de um campo do formulário. */
  private async answer(input: Json, mode: "valid" | "invalid", resolved: { channels: Json; roles: Json; attachments: Json }): Promise<Json | null> {
    const id = input.custom_id as string;
    if (input.type === 4) {
      const dynamic = mode === "valid" ? await this.options.fieldValue?.(id) : undefined;
      const value = dynamic ?? (mode === "valid" ? validText(id, input) : invalidText(id));
      if (!value && !input.required) return null;
      return { type: 4, id: input.id ?? 0, custom_id: id, value };
    }
    if (input.type === 3) {
      const options = (input.options as Json[]) ?? [];
      const preferred = options.find((o) => o.value === "random" || o.value === "yes" || o.value === "true") ?? options[0];
      return { type: 3, id: input.id ?? 0, custom_id: id, values: preferred ? [preferred.value] : [] };
    }
    if (input.type === 8) {
      const channel = this.fake.textChannels().find((c) => c.name === "equipe") ?? this.fake.textChannels()[0]!;
      resolved.channels[channel.id as string] = { id: channel.id, name: channel.name, type: ChannelType.GuildText, permissions: "0" };
      return { type: 8, id: input.id ?? 0, custom_id: id, values: [channel.id] };
    }
    if (input.type === 6) {
      const role = this.fake.roles.get(this.fake.planRoleId)!;
      resolved.roles[role.id as string] = role;
      return { type: 6, id: input.id ?? 0, custom_id: id, values: [role.id] };
    }
    if (input.type === 19) {
      const attachment = fakeAttachment(/keys/i.test(id) ? "chaves.txt" : /file|arquivo/i.test(id) ? "entrega.txt" : "foto.png");
      resolved.attachments[attachment.id] = attachment;
      return { type: 19, id: input.id ?? 0, custom_id: id, values: [attachment.id] };
    }
    return null;
  }

  // ---------------------------------------------------------------
  // Limites do Discord
  // ---------------------------------------------------------------

  private checkLimits(message: FakeMessage, where: string, actor: string): void {
    let count = 0;
    let text = 0;
    const ids: string[] = [];
    for (const c of walk(message.components)) {
      count += 1;
      if (c.type === 10) text += String(c.content ?? "").length;
      if (c.custom_id) {
        ids.push(c.custom_id as string);
        if (String(c.custom_id).length > 100) this.problems.push({ where, actor: this.name(actor), problem: `identificador com mais de 100 letras: ${c.custom_id}` });
      }
      if (c.type === 2 && !c.label && !c.emoji) this.problems.push({ where, actor: this.name(actor), problem: "botão sem texto nem emoji" });
      if (c.type === 2 && String(c.label ?? "").length > 80) this.problems.push({ where, actor: this.name(actor), problem: `botão com texto longo: ${c.label}` });
      if (c.type === 3 && ((c.options as unknown[]) ?? []).length > 25) this.problems.push({ where, actor: this.name(actor), problem: "menu com mais de 25 opções" });
    }
    const isV2 = (message.flags & 32768) !== 0;
    if (isV2 && count > 40) this.problems.push({ where, actor: this.name(actor), problem: `${count} componentes (máximo 40)` });
    if (isV2 && text > 4000) this.problems.push({ where, actor: this.name(actor), problem: `${text} caracteres (máximo 4000)` });
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (dup.length) this.problems.push({ where, actor: this.name(actor), problem: `botões com o mesmo identificador: ${dup.join(", ")}` });
    if (isV2 && message.components.length > 0) {
      const signature = JSON.stringify(message.components).replace(/\d{17,20}/g, "#").replace(/[A-Z0-9]{6,}/g, "X").slice(0, 400);
      if (!this.screens.has(signature)) this.screens.set(signature, message.components);
    }
  }

  private checkModal(modal: Modal, where: string, actor: string): void {
    if (String(modal.title ?? "").length > 45) this.problems.push({ where, actor: this.name(actor), problem: `título do formulário com mais de 45 letras: ${modal.title}` });
    if (modal.components.length > 5) this.problems.push({ where, actor: this.name(actor), problem: "formulário com mais de 5 campos" });
  }

  /** Anota um problema fora de uma interação (ex.: numa rotina automática). */
  report(where: string, problem: string): void {
    this.problems.push({ where, actor: "sistema", problem });
  }

  /** Nova rodada: tudo pode ser clicado de novo. */
  resetSeen(): void {
    this.seen.clear();
    this.perKey.clear();
    this.queue = [];
    this.commit = [];
    this.late = [];
  }

  /** Resumo do que foi usado (para conferir que nada ficou de fora). */
  coverage(): string[] {
    return [...this.visited.keys()].sort();
  }
}

function hash(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return h.toString(36);
}

export function keyOf(customId: string): string {
  const [area = "", action = ""] = customId.split(":");
  return `${area}:${action}`;
}

export function* walk(components: Json[] | undefined): Generator<Json> {
  for (const c of components ?? []) {
    yield c;
    if (Array.isArray(c.components)) yield* walk(c.components as Json[]);
    if (c.accessory) yield* walk([c.accessory as Json]);
    if (c.component) yield* walk([c.component as Json]);
  }
}

function describeOptions(options: Json[]): string {
  return options
    .map((o) => (o.type === 1 || o.type === 2 ? `${o.name} ${describeOptions((o.options as Json[]) ?? [])}` : `${o.name}:${String(o.value).slice(0, 30)}`))
    .join(" ")
    .trim();
}

export function fakeAttachment(filename: string): { id: string; filename: string; size: number; url: string; proxy_url: string; content_type: string } {
  return {
    id: snowflake(),
    filename,
    size: 120,
    url: `https://cdn.discordapp.test/attachments/1/${filename}`,
    proxy_url: `https://media.discordapp.test/${filename}`,
    content_type: filename.endsWith(".png") ? "image/png" : "text/plain",
  };
}

const VALID: Record<string, string> = {
  productVariants: "",
  panelTitle: "Cargos de teste",
  panelDescription: "Escolha seus cargos",
  roleDays: "30",
  quantity: "2",
  description: "Descrição de teste com **negrito**.",
  content: "Seu acesso: https://exemplo.test/acesso",
  keys: "CHAVE-A1\nCHAVE-A2\nCHAVE-A3",
  activationNote: "Anotação de teste",
  activationGuild: "123456789012345678",
  suspensionReason: "Motivo de teste da suspensão",
  storeTitle: "Loja Teste",
  storeDescription: "A melhor loja de teste",
  storeFooter: "Rodapé de teste",
  storeColor: "#22D3EE",
  storeImageUrl: "https://cdn.discordapp.test/banner.png",
  coupon: "TESTE10",
  payerName: "Fulano de Tal",
  ticketDescription: "Preciso de ajuda com um pedido de teste.",
  search: "Produto",
  productName: "Produto do formulário",
  productPrice: "15,90",
  productImage: "https://cdn.discordapp.test/produto.png",
  stockCount: "10",
  blockReason: "Bloqueio de teste",
  refundReason: "Reembolso de teste",
  reviewComment: "Ótimo atendimento!",
  captcha: "ABC123",
  pixKey: "123e4567-e89b-12d3-a456-426614174000",
  pixName: "Loja Teste",
  pixCity: "Sao Paulo",
};

function validText(id: string, input: Json): string {
  const value = VALID[id] ?? (input.value as string) ?? "Texto de teste";
  const min = Number(input.min_length ?? 0);
  const max = Number(input.max_length ?? 4000);
  return value.padEnd(min, "x").slice(0, max);
}

/** Dados errados: o bot deve recusar com uma mensagem, sem erro inesperado. */
function invalidText(id: string): string {
  if (/price|Price|quantity|stockCount|roleDays/.test(id)) return "abc";
  if (/Guild|guild/.test(id)) return "abc";
  if (/pixKey/.test(id)) return "chave-errada";
  if (/Color/.test(id)) return "azul";
  if (/ImageUrl|productImage/.test(id)) return "nao-e-um-link";
  if (/keys/.test(id)) return " ";
  return "x";
}
