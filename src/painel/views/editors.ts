// Formulários de edição do painel (só admin). Cada um vira um comando na fila, executado pelo bot da loja
// com as mesmas regras do Discord; o painel só preenche os valores atuais. O conteúdo de entrega nunca é
// mostrado: o campo começa vazio e só serve para trocar. Formato: seções com título e uma frase curta
// (explicação à esquerda e campos à direita no computador), botão de salvar no fim de cada uma; ação
// perigosa (remover, apagar) é texto vermelho com confirmação, nunca o botão principal.
import type { Category, Coupon, Product } from "../../generated/prisma/client.js";
import type { ProductWithCategory } from "../../modules/products/product.service.js";
import { randomToken } from "../../lib/crypto.js";
import type { Directory } from "../guild-directory.js";
import { formatDateTime } from "../format.js";
import { html, raw, type SafeHtml } from "../html.js";
import { DELIVERY, plural, STOCK_MODE } from "../labels.js";
import type { Viewer } from "./actions.js";
import { actionForm, hiddenCsrf, panel } from "./components.js";
import { icon } from "./icons.js";

/** 1990 → "19,90" (o campo aceita também "R$ 19,90"). */
function centsInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

/**
 * Formulário que grava um comando. `upload` = tem arquivo (vai para /acao/envio, que aceita mais). O botão é
 * neutro; `tone: "primary"` (ciano) só na ação principal da tela, como criar ou publicar.
 */
export function editForm(input: {
  viewer: Viewer;
  type: string;
  back: string;
  fields?: Record<string, string>;
  body: SafeHtml;
  submit: string;
  tone?: "primary" | "danger" | "default";
  confirm?: string;
  upload?: boolean;
  /** Linha curta ao lado do botão (ex.: o que continua só no Discord). */
  note?: string;
}): SafeHtml {
  const v = input.viewer;
  const tone = input.tone ?? "default";
  return html`<form method="post" action="/loja/${v.storeId}/acao${input.upload ? "/envio" : ""}" class="edit"${input.confirm ? html` data-confirm="${input.confirm}"` : ""}>
${hiddenCsrf(v.csrf)}<input type="hidden" name="tipo" value="${input.type}"><input type="hidden" name="chave" value="${randomToken(16)}"><input type="hidden" name="voltar" value="${input.back}">
${Object.entries(input.fields ?? {}).map(([k, value]) => html`<input type="hidden" name="${k}" value="${value}">`)}
${input.body}
<div class="form-actions"><button type="submit" class="btn${tone === "default" ? "" : ` btn-${tone}`}">${input.submit}</button>${input.note ? html`<span class="help">${input.note}</span>` : ""}</div>
</form>`;
}

/** Seção de formulário: título e explicação curta à esquerda, o conteúdo à direita. */
export function formSection(title: string, intro: string | null, body: SafeHtml, id?: string): SafeHtml {
  return html`<section class="form-section"${id ? html` id="${id}"` : ""}><div class="form-intro"><h2>${title}</h2>${intro ? html`<p>${intro}</p>` : ""}</div><div class="form-body">${body}</div></section>`;
}

/** Grupo de seções num painel (ex.: "Editar produto"). */
export function formPanel(title: string, sections: SafeHtml[], meta?: SafeHtml | string | null, id?: string): SafeHtml {
  return html`<div${id ? html` id="${id}"` : ""}>${panel(title, html`${sections}`, { meta: meta ?? null })}</div>`;
}

let fieldSeq = 0;
const fieldId = (name: string) => `f-${name}-${++fieldSeq}`;

export function textField(name: string, label: string, value: string | null, options: { max?: number; hint?: string; type?: string; placeholder?: string; required?: boolean } = {}): SafeHtml {
  const id = fieldId(name);
  return html`<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${options.type ?? "text"}" name="${name}" value="${value ?? ""}"${
    options.max ? html` maxlength="${String(options.max)}"` : ""
  }${options.placeholder ? html` placeholder="${options.placeholder}"` : ""}${options.required ? raw(" required") : ""}${options.type === "number" ? raw(' inputmode="numeric"') : ""}>${
    options.hint ? html`<p class="help">${options.hint}</p>` : ""
  }</div>`;
}

export function textArea(
  name: string,
  label: string,
  value: string | null,
  options: { max?: number; hint?: string; rows?: number; placeholder?: string; id?: string } = {},
): SafeHtml {
  const id = options.id ?? fieldId(name);
  return html`<div class="field"><label for="${id}">${label}</label><textarea id="${id}" name="${name}" rows="${String(options.rows ?? 4)}"${
    options.max ? html` maxlength="${String(options.max)}"` : ""
  }${options.placeholder ? html` placeholder="${options.placeholder}"` : ""}>${value ?? ""}</textarea>${options.hint ? html`<p class="help">${options.hint}</p>` : ""}</div>`;
}

export function selectField(name: string, label: string, options: [value: string, text: string][], selected: string | null, hint?: string): SafeHtml {
  const id = fieldId(name);
  // Canal apagado, fora da lista ou cargo recém-criado: mantém o atual em vez de mandar "nenhum" sem querer.
  if (selected && !options.some(([value]) => value === selected)) options = [[selected, `Atual (não aparece na lista: ${selected})`], ...options];
  return html`<div class="field"><label for="${id}">${label}</label><select id="${id}" name="${name}">${options.map(
    ([value, text]) => html`<option value="${value}"${value === (selected ?? "") ? raw(" selected") : ""}>${text}</option>`,
  )}</select>${hint ? html`<p class="help">${hint}</p>` : ""}</div>`;
}

/** Canais (ou categorias) do servidor da loja; `none` = opção para deixar sem. */
export function channelOptions(directory: Directory, kind: "text" | "category", none?: string): [string, string][] {
  const list = directory.channels.filter((c) => c.kind === kind).map((c): [string, string] => [c.id, kind === "text" ? `#${c.name}${c.parent ? ` (${c.parent})` : ""}` : c.name]);
  return none ? [["", none], ...list] : list;
}

/** Cargos para escolher (sem os de bot/integração e sem os de `exclude`, como os da equipe). */
export function roleOptions(directory: Directory, none?: string, exclude: readonly (string | null)[] = []): [string, string][] {
  const list = directory.roles.filter((r) => !r.managed && !exclude.includes(r.id)).map((r): [string, string] => [r.id, `@${r.name}`]);
  return none ? [["", none], ...list] : list;
}

export const directoryMissing = html`<div class="banner banner-warning">${icon("alert")}<span>Não consegui ler os canais e cargos do servidor agora. Recarregue a página em instantes.</span></div>`;
const row = (...fields: SafeHtml[]) => html`<div class="form-row">${fields}</div>`;

const DELIVERY_OPTIONS = Object.entries(DELIVERY) as [string, string][];
const STOCK_OPTIONS = Object.entries(STOCK_MODE) as [string, string][];

// ---------------------------------------------------------------------
// Produtos
// ---------------------------------------------------------------------

export function newProductForm(viewer: Viewer, categories: Category[]): SafeHtml {
  const back = `/loja/${viewer.storeId}/produtos`;
  const body = categories.length
    ? editForm({
        viewer,
        type: "product.create",
        back,
        tone: "primary",
        submit: "Criar produto",
        body: html`${row(
          textField("name", "Nome", null, { max: 80, required: true, placeholder: "Ex.: VIP 30 dias" }),
          textField("price", "Preço", null, { required: true, placeholder: "19,90" }),
        )}${row(
          selectField("categoryId", "Categoria", categories.map((c) => [c.id, c.name]), null),
          selectField("deliveryType", "Como o cliente recebe", DELIVERY_OPTIONS, "TEXT"),
          selectField("stockMode", "Estoque", STOCK_OPTIONS, "UNLIMITED", "Entrega por chave usa sempre a lista de chaves."),
        )}`,
      })
    : html`<p class="note">Crie uma categoria antes: <a class="btn" href="/loja/${viewer.storeId}/categorias">Categorias</a></p>`;
  return formPanel("Novo produto", [formSection("O básico", "Ele nasce parado. Depois de criar, complete a entrega e o estoque e ative.", body)], null, "novo-produto");
}

export function productEditors(input: {
  viewer: Viewer;
  product: ProductWithCategory;
  categories: Category[];
  /** Produtos que podem virar variação deste (mesma categoria). */
  candidates: Product[];
  /** Cargos da equipe e de verificado: o bot não vende (nem aparecem na lista). */
  reservedRoleIds?: (string | null)[];
  currentVariantIds: string[];
  directory: Directory | null;
  hasFile: boolean;
  now: Date;
}): SafeHtml {
  const { viewer, product: p } = input;
  const back = `/loja/${viewer.storeId}/produto/${p.id}`;
  const base = { viewer, back, fields: { productId: p.id } };
  const promoOn = p.promoPriceCents !== null && p.promoEndsAt !== null && p.promoEndsAt > input.now;
  const sections: SafeHtml[] = [];

  sections.push(
    formSection(
      "Situação",
      p.active ? "À venda: aparece na loja e nos anúncios." : "Parado: não aparece na loja.",
      html`<div class="actions">${actionForm({
        storeId: viewer.storeId,
        csrf: viewer.csrf,
        back,
        type: "product.active",
        fields: { productId: p.id, active: p.active ? "nao" : "sim" },
        label: p.active ? "Desativar (tirar da loja)" : "Ativar (colocar à venda)",
        tone: p.active ? "default" : "primary",
        confirm: p.active ? "Tirar o produto da loja? Ele some dos anúncios e do painel." : undefined,
      })}</div>`,
    ),
  );

  sections.push(
    formSection(
      "Nome, preço e categoria",
      "Pedidos já criados mantêm o preço da compra.",
      editForm({
        ...base,
        type: "product.update",
        submit: "Salvar",
        body: html`${textField("name", "Nome", p.name, { max: 80, required: true })}${row(
          textField("price", "Preço", centsInput(p.priceCents), { required: true }),
          selectField("categoryId", "Categoria", input.categories.map((c) => [c.id, c.name]), p.categoryId),
        )}`,
      }),
    ),
  );

  sections.push(
    formSection(
      "Descrição",
      "Aparece no anúncio, abaixo do nome.",
      editForm({ ...base, type: "product.description", submit: "Salvar descrição", body: textArea("description", "Descrição", p.description, { max: 2000, rows: 5 }) }),
    ),
  );

  // Entrega: cada tipo tem o seu formulário. O conteúdo atual nunca aparece.
  if (p.deliveryType === "TEXT" || p.deliveryType === "LINK") {
    sections.push(
      formSection(
        "O que o cliente recebe",
        p.deliveryContent ? "Já existe um conteúdo salvo (fica escondido aqui). Escreva o novo só se quiser trocar." : "Ainda sem conteúdo: sem ele o produto não pode ser ativado.",
        editForm({
          ...base,
          type: "product.content",
          submit: "Salvar conteúdo",
          body: textArea("content", p.deliveryType === "LINK" ? "Link de entrega (https://...)" : "Texto de entrega", null, { max: 3500, rows: 5 }),
        }),
      ),
    );
  } else if (p.deliveryType === "FILE") {
    sections.push(
      formSection(
        "Arquivo que o cliente recebe",
        input.hasFile ? "Já existe um arquivo salvo. Enviar outro troca o atual." : "Ainda sem arquivo: sem ele o produto não pode ser ativado.",
        editForm({
          ...base,
          type: "product.file",
          upload: true,
          submit: "Enviar arquivo",
          body: html`<div class="field"><label for="file-${p.id}">Arquivo (até 8 MB)</label><input id="file-${p.id}" type="file" data-file-into="filedata-${p.id}" data-name-into="filename-${p.id}"><p class="help">Precisa do JavaScript ligado no navegador.</p></div>
<input type="hidden" id="filedata-${p.id}" name="file"><input type="hidden" id="filename-${p.id}" name="fileName">`,
        }),
      ),
    );
  } else if (p.deliveryType === "ROLE") {
    sections.push(
      formSection(
        "Cargo que o cliente ganha",
        "O bot precisa estar acima desse cargo. Cargos da equipe e de moderação são recusados.",
        input.directory
          ? editForm({
              ...base,
              type: "product.role",
              submit: "Salvar cargo",
              body: row(
                selectField("roleId", "Cargo", roleOptions(input.directory, undefined, input.reservedRoleIds ?? []), p.deliveryRoleId),
                textField("days", "Por quantos dias", p.roleDays ? String(p.roleDays) : null, { type: "number", hint: "Vazio = para sempre." }),
              ),
            })
          : directoryMissing,
      ),
    );
  } else if (p.deliveryType === "KEY") {
    sections.push(formSection("O que o cliente recebe", "Cada compra entrega uma chave da lista.", html`<a class="btn" href="/loja/${viewer.storeId}/estoque/${p.id}">${icon("key")}Adicionar chaves</a>`));
  } else {
    sections.push(formSection("O que o cliente recebe", "Entrega manual: depois do pagamento, a equipe entrega e marca o pedido como entregue.", raw("")));
  }

  sections.push(
    formSection(
      "Foto",
      "A foto enviada fica guardada no canal de logs da loja. Deixe os dois campos vazios para tirar a foto.",
      editForm({
        ...base,
        type: "product.photo",
        upload: true,
        submit: "Salvar foto",
        body: html`<div class="field"><label for="photo-${p.id}">Foto do computador (PNG, JPG, GIF ou WEBP, até 5 MB)</label><input id="photo-${p.id}" type="file" accept="image/png,image/jpeg,image/gif,image/webp" data-image-into="photodata-${p.id}"></div>
<input type="hidden" id="photodata-${p.id}" name="photo">
${textField("url", "Ou um link de imagem (https://...)", p.imageUrl, { max: 2000 })}`,
      }),
    ),
  );

  sections.push(
    formSection(
      "Promoção relâmpago",
      promoOn ? `Ligada até ${formatDateTime(p.promoEndsAt)}.` : "Preço menor por algumas horas. Os anúncios se atualizam sozinhos.",
      html`${editForm({
        ...base,
        type: "product.promo",
        submit: promoOn ? "Trocar promoção" : "Ligar promoção",
        body: row(
          textField("price", "Preço da promoção", promoOn ? centsInput(p.promoPriceCents!) : null, { placeholder: "14,90", hint: "Menor que o preço normal." }),
          textField("hours", "Por quantas horas", null, { type: "number", placeholder: "24", hint: "De 1 a 720 horas." }),
        ),
      })}${
        promoOn
          ? actionForm({ storeId: viewer.storeId, csrf: viewer.csrf, back, fields: { productId: p.id, end: "sim" }, type: "product.promo", label: "Encerrar promoção agora" })
          : ""
      }`,
    ),
  );

  if (!p.variantOfId && input.candidates.length > 0) {
    sections.push(
      formSection(
        "Variações",
        "As escolhidas aparecem num menu no anúncio deste produto (ex.: 30, 90 e 365 dias). Só da mesma categoria.",
        editForm({
          ...base,
          type: "product.variants",
          submit: "Salvar variações",
          body: html`<div class="checks">${input.candidates.map(
            (c) => html`<label class="check"><input type="checkbox" name="variantIds" value="${c.id}"${input.currentVariantIds.includes(c.id) ? raw(" checked") : ""}> ${c.name}</label>`,
          )}</div>`,
        }),
      ),
    );
  }

  sections.push(
    formSection(
      "Anunciar num canal",
      "Publica o anúncio com o botão de comprar. Ele se atualiza sozinho quando o preço ou o estoque mudam.",
      !p.active
        ? html`<p class="note">Ative o produto antes de anunciar.</p>`
        : input.directory
          ? editForm({
              ...base,
              type: "product.announce",
              tone: "primary",
              submit: "Publicar anúncio",
              body: row(
                selectField("channelId", "Canal", channelOptions(input.directory, "text"), null),
                selectField("mention", "Avisar", [["", "Ninguém"], ["here", "@here (quem está online)"], ["everyone", "@everyone (todo mundo)"]], ""),
              ),
            })
          : directoryMissing,
    ),
  );

  sections.push(
    formSection(
      "Remover da loja",
      "Some da loja e dos carrinhos. Os pedidos antigos continuam no histórico.",
      actionForm({
        storeId: viewer.storeId,
        csrf: viewer.csrf,
        back,
        type: "product.archive",
        fields: { productId: p.id },
        tone: "danger",
        label: "Remover produto",
        confirm: "Remover o produto? Ele sai da loja e dos carrinhos. Pedidos antigos continuam no histórico.",
      }),
    ),
  );

  return html`${viewer.botOnline ? "" : html`<div class="banner banner-warning">${icon("alert")}<span>O bot da loja está parado agora: as alterações ficam esperando por até 15 minutos.</span></div>`}${formPanel(
    "Editar produto",
    sections,
  )}`;
}

// ---------------------------------------------------------------------
// Estoque
// ---------------------------------------------------------------------

export function stockEditor(viewer: Viewer, product: Product): SafeHtml {
  const back = `/loja/${viewer.storeId}/estoque/${product.id}`;
  const base = { viewer, back, fields: { productId: product.id } };
  if (product.stockMode === "COUNTER") {
    return formPanel("Mudar o estoque", [
      formSection(
        "Quantidade",
        "Quantas unidades você tem agora. As já reservadas em pedidos não contam.",
        editForm({ ...base, type: "stock.count", submit: "Salvar estoque", body: textField("count", "Unidades", String(product.stockCount), { type: "number" }) }),
      ),
    ]);
  }
  if (product.stockMode === "ITEMS") {
    return formPanel("Adicionar chaves", [
      formSection(
        "Chaves e códigos",
        "Uma por linha. Linhas repetidas ou que já existem são ignoradas. As chaves não ficam guardadas na fila depois que o bot termina.",
        editForm({
          ...base,
          type: "stock.keys",
          upload: true,
          submit: "Adicionar chaves",
          body: html`${textArea("keys", "Chaves", null, { rows: 6, id: `keysarea-${product.id}`, placeholder: "AAAA-1111" })}
<div class="field"><label for="keysfile-${product.id}">Ou um arquivo .txt (até 1 MB)</label><input id="keysfile-${product.id}" type="file" accept=".txt,.csv,text/plain" data-txt-into="keysarea-${product.id}"></div>`,
        }),
      ),
    ]);
  }
  return raw("");
}

// ---------------------------------------------------------------------
// Categorias e cupons
// ---------------------------------------------------------------------

/** `withProducts` = categorias com algum produto, inclusive removido (essas o bot não apaga). */
export function categoryEditors(viewer: Viewer, categories: (Category & { productCount: number })[], withProducts: ReadonlySet<string> = new Set()): SafeHtml {
  const back = `/loja/${viewer.storeId}/categorias`;
  const create = editForm({
    viewer,
    back,
    type: "category.create",
    tone: "primary",
    submit: "Criar categoria",
    body: html`${row(textField("name", "Nome", null, { max: 50, required: true }), textField("position", "Ordem", "0", { type: "number", hint: "Menor aparece primeiro." }))}${textField(
      "description",
      "Descrição (opcional)",
      null,
      { max: 200 },
    )}`,
  });
  return html`${formPanel(
    "Categorias",
    categories.length
      ? categories.map((c) =>
          formSection(
            c.name,
            `${plural(c.productCount, "produto", "produtos")}${c.active ? "" : " · escondida da loja"}`,
            html`${editForm({
              viewer,
              back,
              type: "category.update",
              fields: { categoryId: c.id, emoji: c.emoji ?? "" },
              submit: "Salvar",
              body: html`${row(
                textField("name", "Nome", c.name, { max: 50, required: true }),
                textField("position", "Ordem", String(c.position), { type: "number" }),
                selectField("active", "Na loja", [["sim", "Visível"], ["nao", "Escondida"]], c.active ? "sim" : "nao"),
              )}${textField("description", "Descrição", c.description, { max: 200 })}`,
            })}${
              c.productCount === 0 && !withProducts.has(c.id)
                ? actionForm({ storeId: viewer.storeId, csrf: viewer.csrf, back, type: "category.delete", fields: { categoryId: c.id }, tone: "danger", label: "Apagar categoria", confirm: `Apagar a categoria "${c.name}"?` })
                : html`<p class="help">Com produtos (inclusive removidos), não pode ser apagada: deixe-a escondida.</p>`
            }`,
          ),
        )
      : [html`<p class="note">Nenhuma categoria ainda.</p>`],
  )}${formPanel("Nova categoria", [formSection("Nome e ordem", "Agrupa os produtos na loja (ex.: VIP, Moedas, Jogos).", create)])}`;
}

export function couponActions(viewer: Viewer, coupon: Coupon): SafeHtml {
  const back = `/loja/${viewer.storeId}/cupons`;
  return html`<div class="actions">${actionForm({
    storeId: viewer.storeId,
    csrf: viewer.csrf,
    back,
    type: "coupon.active",
    fields: { couponId: coupon.id, active: coupon.active ? "nao" : "sim" },
    label: coupon.active ? "Desligar" : "Ligar",
  })}${actionForm({
    storeId: viewer.storeId,
    csrf: viewer.csrf,
    back,
    type: "coupon.delete",
    fields: { couponId: coupon.id },
    label: "Apagar",
    tone: "danger",
    confirm: `Apagar o cupom ${coupon.code}? Pedidos antigos continuam mostrando o código.`,
  })}</div>`;
}

export function newCouponForm(viewer: Viewer): SafeHtml {
  return formPanel(
    "Novo cupom",
    [
      formSection(
        "Código e desconto",
        "Desconto em porcentagem ou valor fixo, com limite de usos e prazo se quiser.",
        editForm({
          viewer,
          back: `/loja/${viewer.storeId}/cupons`,
          type: "coupon.create",
          tone: "primary",
          submit: "Criar cupom",
          body: html`${row(
            textField("code", "Código", null, { max: 20, required: true, placeholder: "BEMVINDO10", hint: "3 a 20 letras, números, - ou _." }),
            selectField("type", "Tipo", [["PERCENT", "Porcentagem (%)"], ["FIXED", "Valor fixo (R$)"]], "PERCENT"),
            textField("value", "Desconto", null, { required: true, placeholder: "10 ou 5,00", hint: "Porcentagem: 1 a 100. Valor fixo: em reais." }),
          )}${row(
            textField("minOrder", "Pedido mínimo (opcional)", null, { placeholder: "30,00" }),
            textField("maxUses", "Limite de usos (opcional)", null, { type: "number" }),
            textField("perUserLimit", "Usos por cliente", "1", { type: "number", hint: "Vazio = sem limite." }),
            textField("validDays", "Vale por quantos dias (opcional)", null, { type: "number" }),
          )}`,
        }),
      ),
    ],
    null,
    "novo-cupom",
  );
}
