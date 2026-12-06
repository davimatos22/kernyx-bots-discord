// Painel, peças sem banco: HTML com escape automático, regra de quem é da equipe e as variáveis novas.
import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { computeStaffAccess, levelAllows } from "../src/modules/staff/staff-access.js";
import { discordOAuth, safeReturnTo } from "../src/painel/auth/oauth.js";
import { html, raw } from "../src/painel/html.js";
import { linkOf } from "../src/painel/routes/actions.js";
import { painelMessage } from "../src/painel/labels.js";
import { auditSummary } from "../src/painel/views/records.js";
import { maskSecret } from "../src/painel/views/catalog.js";
import { selectField } from "../src/painel/views/editors.js";

describe("HTML do painel", () => {
  it("escapa tudo que vem de fora, inclusive dentro de listas", () => {
    const nome = `<script>alert("x")</script>`;
    const out = html`<p>${nome}</p><ul>${["<b>", "a&b"].map((i) => html`<li>${i}</li>`)}</ul>`.value;
    expect(out).toBe("<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p><ul><li>&lt;b&gt;</li><li>a&amp;b</li></ul>");
  });

  it("só o que o próprio painel monta entra sem escape; nulos somem", () => {
    expect(html`${raw("<br>")}${null}${undefined}${false}${0}`.value).toBe("<br>0");
    expect(html`<a title="${`" onmouseover="x`}">`.value).toBe('<a title="&quot; onmouseover=&quot;x">');
  });
});

describe("quem é da equipe da loja", () => {
  const base = {
    userId: "300000000000000001",
    guildId: "100000000000000001",
    ownerId: "300000000000000009",
    roles: [
      { id: "100000000000000001", permissions: "0" },
      { id: "500000000000000001", permissions: String(1n << 3n) }, // Administrador
      { id: "500000000000000002", permissions: "0" },
      { id: "500000000000000003", permissions: "0" },
    ],
    adminRoleId: "500000000000000002",
    supportRoleId: "500000000000000003",
  };

  it("dono, cargo com Administrador e cargo de admin configurado = admin", () => {
    expect(computeStaffAccess({ ...base, userId: base.ownerId, memberRoleIds: [] })).toBe("admin");
    expect(computeStaffAccess({ ...base, memberRoleIds: ["500000000000000001"] })).toBe("admin");
    expect(computeStaffAccess({ ...base, memberRoleIds: ["500000000000000002"] })).toBe("admin");
  });

  it("cargo de suporte = equipe; nenhum dos dois = nada", () => {
    expect(computeStaffAccess({ ...base, memberRoleIds: ["500000000000000003"] })).toBe("staff");
    expect(computeStaffAccess({ ...base, memberRoleIds: [] })).toBeNull();
    expect(computeStaffAccess({ ...base, memberRoleIds: ["500000000000000003"], supportRoleId: null })).toBeNull();
  });

  it("Administrador dado ao @everyone vale para todos (como no Discord)", () => {
    const roles = base.roles.map((r) => (r.id === base.guildId ? { ...r, permissions: String(1n << 3n) } : r));
    expect(computeStaffAccess({ ...base, roles, memberRoleIds: [] })).toBe("admin");
  });

  it("admin pode o que a equipe pode; a equipe não pode o que é do admin", () => {
    expect(levelAllows("admin", "staff")).toBe(true);
    expect(levelAllows("staff", "staff")).toBe(true);
    expect(levelAllows("staff", "admin")).toBe(false);
    expect(levelAllows(null, "staff")).toBe(false);
  });
});

describe("configuração do painel", () => {
  const required = {
    DISCORD_TOKEN: "x".repeat(70),
    DISCORD_CLIENT_ID: "100000000000000000",
    DISCORD_GUILD_ID: "100000000000000001",
    DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  };

  it("porta padrão 8090; operadores viram lista; endereço sem barra no fim", () => {
    const env = parseEnv({ ...required, PAINEL_URL: "https://painel.kernyxbot.com.br/", PAINEL_OPERADORES: "300000000000000001, 300000000000000002" });
    expect(env.PAINEL_PORT).toBe(8090);
    expect(env.PAINEL_URL).toBe("https://painel.kernyxbot.com.br");
    expect(env.PAINEL_OPERADORES).toEqual(["300000000000000001", "300000000000000002"]);
  });

  it("recusa endereço sem HTTPS (fora do localhost) e operador que não é ID do Discord", () => {
    expect(() => parseEnv({ ...required, PAINEL_URL: "http://painel.kernyxbot.com.br" })).toThrow();
    expect(() => parseEnv({ ...required, PAINEL_OPERADORES: "fulano" })).toThrow();
    expect(parseEnv({ ...required, PAINEL_URL: "http://localhost:8090" }).PAINEL_URL).toBe("http://localhost:8090");
  });

  it("recusa endereço com caminho, ? ou # (o painel fica na raiz; senão os links e a volta do Discord quebram)", () => {
    expect(() => parseEnv({ ...required, PAINEL_URL: "https://kernyxbot.com.br/painel" })).toThrow(/sem caminho/);
    expect(() => parseEnv({ ...required, PAINEL_URL: "https://painel.kernyxbot.com.br/?x=1" })).toThrow(/sem caminho/);
    expect(parseEnv({ ...required, PAINEL_URL: "https://painel.kernyxbot.com.br//" }).PAINEL_URL).toBe("https://painel.kernyxbot.com.br");
  });

  it("link do Discord: escopo identify, PKCE S256 e sem prompt=none (quem nunca entrou precisa ver a tela de autorizar)", () => {
    const url = new URL(discordOAuth({ clientId: "123", clientSecret: "falso", redirectUri: "http://localhost:8090/entrar/retorno" }).authorizeUrl({ state: "s", codeChallenge: "c" }));
    expect(url.origin + url.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(url.searchParams.get("scope")).toBe("identify");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:8090/entrar/retorno");
    expect(url.searchParams.has("prompt")).toBe(false);
  });

  it("depois de entrar, só volta para caminhos do próprio painel", () => {
    expect(safeReturnTo("/loja/kernyx")).toBe("/loja/kernyx");
    expect(safeReturnTo("//site-malicioso.example")).toBeNull();
    expect(safeReturnTo("https://site-malicioso.example")).toBeNull();
    expect(safeReturnTo("/\\site-malicioso.example")).toBeNull();
  });
});

describe("telas de edição", () => {
  it("chave do estoque mascarada: curta mostra menos, nunca quase inteira", () => {
    expect(maskSecret("ABCD-1234-EFGH-5678")).toBe("ABCD…5678");
    expect(maskSecret("ABCDEF12345")).toBe("AB…45");
    expect(maskSecret("12345678")).toBe("••••••••");
  });

  it("campo de escolha mantém o valor atual mesmo fora da lista (salvar outra coisa não apaga)", () => {
    const out = selectField("logChannelId", "Logs", [["", "— nenhum —"], ["111111111111111111", "#geral"]], "999999999999999999").value;
    expect(out).toMatch(/<option value="999999999999999999" selected>/);
    expect(out).not.toMatch(/<option value="" selected>/);
  });
});

describe("links que o bot devolve", () => {
  const link = (href: string) => ({ href, label: "Abrir" });
  it("mensagem do Discord só de discord.com/channels; conexão do Mercado Pago só /mp/conectar com token; sempre https", () => {
    expect(linkOf(link("https://discord.com/channels/100000000000000001/100000000000000002/100000000000000003"), "discord")).not.toBeNull();
    expect(linkOf(link("https://discord.com/channels/100000000000000001/100000000000000002"), "discord")).not.toBeNull();
    expect(linkOf(link("http://discord.com/channels/100000000000000001/100000000000000002"), "discord")).toBeNull();
    expect(linkOf(link("https://discord.com.golpe.example/channels/100000000000000001/100000000000000002"), "discord")).toBeNull();
    expect(linkOf(link("https://discord.com/oauth2/authorize?client_id=1"), "discord")).toBeNull();
    expect(linkOf(link("https://user:senha@discord.com/channels/100000000000000001/100000000000000002"), "discord")).toBeNull();
    expect(linkOf(link("https://kernyx.example/mp/conectar?t=abc"), "mp-connect")).not.toBeNull();
    expect(linkOf(link("https://kernyx.example/outra-coisa?t=abc"), "mp-connect")).toBeNull();
    expect(linkOf(link("https://discord.com/channels/100000000000000001/100000000000000002"), undefined)).toBeNull();
    expect(linkOf({ href: "javascript:alert(1)", label: "x" }, "discord")).toBeNull();
  });
});

describe("mensagens do bot mostradas no painel", () => {
  it("sem emoji nem negrito do Discord, e as dicas apontam para o painel (não para botões e comandos do Discord)", () => {
    expect(painelMessage("Ative o produto antes de anunciar (botão 🟢 Ativar).")).toBe('Ative o produto antes de anunciar (botão "Ativar", em "Situação", na página do produto).');
    expect(painelMessage("Antes de ativar, clique em **📨 Conteúdo** no cartão do produto e escreva o que o cliente recebe.")).toBe(
      'Antes de ativar, escreva o que o cliente recebe em "O que o cliente recebe", na página do produto.',
    );
    expect(painelMessage("Antes de ativar, escolha o cargo que o cliente ganha (botão **Cargo**).")).toBe('Antes de ativar, escolha o cargo que o cliente ganha em "Cargo que o cliente ganha", na página do produto.');
    expect(painelMessage('A categoria "VIP" tem 2 produto(s) vinculado(s), incluindo removidos. Para escondê-la da loja, desative-a com /admin categoria editar ativo:False.')).toMatch(
      /escolha "Escondida" em "Na loja" e salve\.$/,
    );
    expect(painelMessage("Esse pedido é confirmado sozinho assim que o PIX cair. Use **Verificar pagamento**.")).toBe(
      'Esse pedido é confirmado sozinho assim que o PIX cair. Use "Conferir no Mercado Pago", na página do pedido.',
    );
    expect(painelMessage("🔒 Só administradores da loja podem fazer isso.")).toBe("Só administradores da loja podem fazer isso.");
    expect(painelMessage("Etapa atualizada. ⚠️ Não consegui avisar o cliente.")).toBe("Etapa atualizada. Não consegui avisar o cliente.");
    expect(painelMessage('"VIP 🔥" foi removido da loja.')).toBe('"VIP 🔥" foi removido da loja.');
    for (const text of ["Ative o produto antes de anunciar (botão 🟢 Ativar).", "Use **Verificar pagamento**.", "desative-a com /admin categoria editar ativo:False."]) {
      expect(painelMessage(text)).not.toMatch(/\*\*|\/admin|🟢/);
    }
  });
});

describe("registro da loja no painel", () => {
  it("menções do Discord viram texto legível (o painel não transforma <@id> em nome)", () => {
    const summary = "🛡️ Prazo de \"VIP\" acabou: cargo <@&400000000000000010> tirado de <@300000000000000003> no <#500000000000000001>.";
    expect(auditSummary({ type: "x", data: { summary } })).toBe('Prazo de "VIP" acabou: cargo @400000000000000010 tirado de @300000000000000003 no #500000000000000001.');
  });
});
