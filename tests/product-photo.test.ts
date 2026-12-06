import { describe, expect, it } from "vitest";
import { discordAttachmentBase, validateImageUrl } from "../src/modules/products/product.validation.js";

const SIGNED = "https://cdn.discordapp.com/attachments/111/222/foto.png?ex=6aca8481&is=6ac93301&hm=6af5389fdc6b&";

describe("foto do produto", () => {
  it("link de anexo do Discord fica sem a validade (o Discord renova sozinho ao mostrar)", () => {
    expect(discordAttachmentBase(SIGNED)).toBe("https://cdn.discordapp.com/attachments/111/222/foto.png");
    expect(discordAttachmentBase(SIGNED.replace("cdn.discordapp.com", "media.discordapp.net"))).toBe(
      "https://cdn.discordapp.com/attachments/111/222/foto.png",
    );
    expect(validateImageUrl(SIGNED)).toBe("https://cdn.discordapp.com/attachments/111/222/foto.png");
  });

  it("links de outros sites continuam iguais", () => {
    expect(discordAttachmentBase("https://i.imgur.com/abc.png")).toBeNull();
    expect(discordAttachmentBase("https://cdn.discordapp.com/emojis/123.png")).toBeNull();
    expect(validateImageUrl("https://i.imgur.com/abc.png?x=1")).toBe("https://i.imgur.com/abc.png?x=1");
    expect(validateImageUrl("  ")).toBeNull();
  });

  it("recusa link temporário de formulário e link sem https", () => {
    expect(() => validateImageUrl("https://cdn.discordapp.com/ephemeral-attachments/1/2/foto.png?ex=1")).toThrow(/temporário/);
    expect(() => validateImageUrl("http://site.com/foto.png")).toThrow(/https/);
  });
});
