import { describe, expect, it } from "vitest";
import { analyzeMessage, extractDomains, FloodTracker, looksLikeScam } from "../src/modules/security/automod.js";

const rules = { links: "invites" as const, scam: true, mentionLimit: 5 };

describe("moderação automática", () => {
  it("acha domínios, com ou sem https, e ignora frases com ponto", () => {
    expect(extractDomains("olha https://www.exemplo.com.br/x e loja.gg")).toEqual(["exemplo.com.br", "loja.gg"]);
    expect(extractDomains("ok.vamos sim. tudo.certo")).toEqual([]);
  });

  it("pega golpes que imitam Discord e Steam, mas não os sites oficiais", () => {
    expect(looksLikeScam("pega teu nitro https://dlscord-gift.com/abc")).toMatch(/site falso/);
    expect(looksLikeScam("https://steamcommunlty.ru/trade")).toMatch(/site falso/);
    expect(looksLikeScam("FREE NITRO for everyone https://nitro-drop.xyz")).not.toBeNull();
    expect(looksLikeScam("Nitro grátis aqui https://bit.ly/abc")).toMatch(/Nitro grátis/);
    expect(looksLikeScam("meu servidor https://discord.gg/abc")).toBeNull();
    expect(looksLikeScam("https://discord.com/channels/1/2")).toBeNull();
  });

  it("bloqueia convites; link comum só no modo 'todos'", () => {
    expect(analyzeMessage("entra aí discord.gg/abcde", 0, rules)?.kind).toBe("invite");
    expect(analyzeMessage("https://discord.com/invite/abcde", 0, rules)?.kind).toBe("invite");
    expect(analyzeMessage("https://youtube.com/watch?v=1", 0, rules)).toBeNull();
    expect(analyzeMessage("https://youtube.com/watch?v=1", 0, { ...rules, links: "all" })?.kind).toBe("link");
    expect(analyzeMessage("https://tenor.com/view/gato", 0, { ...rules, links: "all" })).toBeNull();
    expect(analyzeMessage("discord.gg/abcde", 0, { ...rules, links: "off" })).toBeNull();
  });

  it("menções em massa a partir do limite", () => {
    expect(analyzeMessage("oi", 5, rules)?.kind).toBe("mentions");
    expect(analyzeMessage("oi", 4, rules)).toBeNull();
    expect(analyzeMessage("oi", 50, { ...rules, mentionLimit: 0 })).toBeNull();
  });

  it("flood: rajada de mensagens e mensagem repetida", () => {
    const flood = new FloodTracker({ burst: 4, windowMs: 3000, repeats: 3 });
    expect(flood.hit("u", "a", 0)).toBeNull();
    expect(flood.hit("u", "b", 500)).toBeNull();
    expect(flood.hit("u", "c", 1000)).toBeNull();
    expect(flood.hit("u", "d", 1500)).toMatch(/4 mensagens/);
    flood.reset("u");
    expect(flood.hit("u", "compra aqui", 10_000)).toBeNull();
    expect(flood.hit("u", "Compra aqui", 15_000)).toBeNull();
    expect(flood.hit("u", "compra aqui ", 20_000)).toMatch(/repetida/);
    expect(flood.hit("outra", "compra aqui", 20_000)).toBeNull();
  });
});
