// /admin produto ...
// Dica: depois de criar, quase tudo pode ser feito pelos botões do cartão do produto (/admin produto ver).
import { ChannelType, type ChatInputCommandInteraction, type SlashCommandSubcommandGroupBuilder } from "discord.js";
import { discordTime } from "../../../utils/text.js";
import type { DeliveryType, StockMode } from "../../../generated/prisma/client.js";
import { BusinessRuleError, isAppError, ValidationError } from "../../../lib/errors.js";
import {
  archiveProduct,
  createProduct,
  getProductOrThrow,
  setProductActive,
  setProductPromo,
  updateProduct,
  type UpdateProductInput,
} from "../../../modules/products/product.service.js";
import { storeProductPhoto } from "../../product-photos.js";
import { publishProductPost } from "../../product-posts.js";
import { openView } from "../../respond.js";
import { productAdminScreen, productListScreen } from "../../screens/admin.screens.js";
import { messageView } from "../../ui/common.js";
import { deliveryContentModal, productDescriptionModal, productFileModal } from "../../ui/modals.js";
import { readPrice } from "./admin.options.js";

const DELIVERY_CHOICES: { name: string; value: DeliveryType }[] = [
  { name: "Texto (entrega automática)", value: "TEXT" },
  { name: "Link (entrega automática)", value: "LINK" },
  { name: "Chave/código (entrega automática, 1 por unidade)", value: "KEY" },
  { name: "Arquivo (entrega automática)", value: "FILE" },
  { name: "Manual (a equipe entrega)", value: "MANUAL" },
  { name: "Cargo no servidor (automática, com ou sem prazo)", value: "ROLE" },
];

const STOCK_CHOICES: { name: string; value: StockMode }[] = [
  { name: "Ilimitado", value: "UNLIMITED" },
  { name: "Quantidade fixa (ex.: 10 unidades)", value: "COUNTER" },
  { name: "Lista de chaves/códigos (escolhida sozinha na entrega por chave)", value: "ITEMS" },
];

export function buildProductGroup(g: SlashCommandSubcommandGroupBuilder): SlashCommandSubcommandGroupBuilder {
  return g
    .setName("produto")
    .setDescription("Gerenciar produtos")
    .addSubcommand((s) =>
      s
        .setName("criar")
        .setDescription("Cria um produto (ele começa desativado)")
        .addStringOption((o) => o.setName("nome").setDescription("Nome do produto").setRequired(true).setMaxLength(80))
        .addStringOption((o) => o.setName("preco").setDescription("Preço, ex.: 19,90").setRequired(true).setMaxLength(20))
        .addStringOption((o) =>
          o.setName("categoria").setDescription("Categoria").setRequired(true).setAutocomplete(true),
        )
        .addStringOption((o) =>
          o.setName("entrega").setDescription("Como o produto é entregue").setRequired(true).addChoices(...DELIVERY_CHOICES),
        )
        .addStringOption((o) =>
          o.setName("estoque").setDescription("Como o estoque é controlado").setRequired(true).addChoices(...STOCK_CHOICES),
        )
        .addIntegerOption((o) =>
          o.setName("quantidade").setDescription("Unidades iniciais (só para estoque de quantidade fixa)").setMinValue(0).setMaxValue(1_000_000),
        )
        .addStringOption((o) =>
          o.setName("descricao").setDescription("Descrição curta (para textos longos use o botão Descrição)").setMaxLength(2000),
        )
        .addAttachmentOption((o) => o.setName("foto").setDescription("Foto do produto, enviada do celular ou do computador"))
        .addStringOption((o) => o.setName("imagem_url").setDescription("Ou um link https da imagem do produto").setMaxLength(2000))
        .addBooleanOption((o) => o.setName("ativo").setDescription("Já ativar na loja? (padrão: não)")),
    )
    .addSubcommand((s) =>
      s
        .setName("editar")
        .setDescription("Edita nome, preço, categoria ou foto")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName("nome").setDescription("Novo nome").setMaxLength(80))
        .addStringOption((o) => o.setName("preco").setDescription("Novo preço, ex.: 19,90").setMaxLength(20))
        .addStringOption((o) => o.setName("categoria").setDescription("Nova categoria").setAutocomplete(true))
        .addAttachmentOption((o) => o.setName("foto").setDescription("Nova foto, enviada do celular ou do computador"))
        .addStringOption((o) => o.setName("imagem_url").setDescription("Ou um novo link https da imagem").setMaxLength(2000))
        .addBooleanOption((o) => o.setName("remover_imagem").setDescription("Remover a foto atual?")),
    )
    .addSubcommand((s) =>
      s
        .setName("status")
        .setDescription("Ativa ou desativa um produto na loja")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName("ativo").setDescription("Ativo na loja?").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("descricao")
        .setDescription("Edita a descrição completa (abre um formulário)")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("conteudo")
        .setDescription("Define o texto/link entregue após o pagamento (abre um formulário)")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("arquivo")
        .setDescription("Envia o arquivo entregue após o pagamento (abre um formulário)")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("anunciar")
        .setDescription("Publica o produto num canal: todo mundo vê e compra direto pela mensagem")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true))
        .addChannelOption((o) =>
          o
            .setName("canal")
            .setDescription("Canal do anúncio")
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addStringOption((o) =>
          o
            .setName("marcar")
            .setDescription("Avisar o servidor? (padrão: não marcar ninguém)")
            .addChoices({ name: "@here (quem está online)", value: "here" }, { name: "@everyone (todo mundo)", value: "everyone" }),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("promocao")
        .setDescription("Promoção relâmpago: preço especial por algumas horas, com contagem regressiva")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName("preco").setDescription("Preço da promoção, ex.: 14,90").setMaxLength(20))
        .addIntegerOption((o) => o.setName("horas").setDescription("Por quantas horas (1 a 720)").setMinValue(1).setMaxValue(720))
        .addBooleanOption((o) => o.setName("encerrar").setDescription("Encerra a promoção agora")),
    )
    .addSubcommand((s) =>
      s
        .setName("ver")
        .setDescription("Abre o cartão do produto, com botões para editar tudo")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("listar")
        .setDescription("Lista os produtos (e cria novos pelo botão)")
        .addStringOption((o) => o.setName("categoria").setDescription("Filtrar por categoria").setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("remover")
        .setDescription("Remove o produto da loja (o histórico de pedidos é mantido)")
        .addStringOption((o) => o.setName("produto").setDescription("Produto").setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName("confirmar").setDescription("Confirma a remoção?").setRequired(true)),
    );
}

function nextSteps(deliveryType: DeliveryType, stockMode: StockMode, active: boolean): string {
  const steps: string[] = [];
  if (deliveryType === "TEXT" || deliveryType === "LINK") steps.push("• 📨 **Conteúdo**: o que o cliente recebe");
  if (deliveryType === "FILE") steps.push("• 📎 **Arquivo**: o arquivo que o cliente recebe");
  if (deliveryType === "ROLE") steps.push("• 👤 **Cargo**: o cargo que o cliente ganha e por quantos dias");
  if (stockMode === "ITEMS") steps.push("• 📦 **Adicionar chaves**: uma por linha");
  if (stockMode === "COUNTER") steps.push("• 📦 **Estoque**: ajuste quando quiser");
  if (!active) steps.push("• 🟢 **Ativar** quando estiver tudo pronto");
  return steps.length ? `\n**Próximos passos (botões abaixo):**\n${steps.join("\n")}` : "";
}

export async function handleProduct(i: ChatInputCommandInteraction): Promise<void> {
  const sub = i.options.getSubcommand();

  // Subcomandos que abrem formulário: o formulário precisa ser a primeira resposta.
  if (sub === "descricao") {
    const product = await getProductOrThrow(i.options.getString("produto", true));
    await i.showModal(productDescriptionModal(product));
    return;
  }
  if (sub === "conteudo") {
    const product = await getProductOrThrow(i.options.getString("produto", true));
    if (product.deliveryType !== "TEXT" && product.deliveryType !== "LINK") {
      throw new ValidationError(
        product.deliveryType === "KEY"
          ? "Este produto entrega chaves. Adicione-as com /admin estoque chaves."
          : product.deliveryType === "FILE"
            ? "Este produto entrega um arquivo. Use /admin produto arquivo."
            : "Este tipo de entrega não usa conteúdo fixo.",
      );
    }
    await i.showModal(deliveryContentModal(product));
    return;
  }
  if (sub === "arquivo") {
    const product = await getProductOrThrow(i.options.getString("produto", true));
    if (product.deliveryType !== "FILE") throw new ValidationError("Este produto não usa entrega por arquivo.");
    await i.showModal(productFileModal(product));
    return;
  }

  await openView(i, async () => {
    switch (sub) {
      case "criar": {
        const deliveryType = i.options.getString("entrega", true) as DeliveryType;
        const stockMode = i.options.getString("estoque", true) as StockMode;
        const quantity = i.options.getInteger("quantidade");
        if (quantity !== null && stockMode !== "COUNTER") {
          throw new ValidationError("A opção \"quantidade\" só vale para o estoque de quantidade fixa.");
        }
        const photo = i.options.getAttachment("foto");
        const product = await createProduct(
          {
            name: i.options.getString("nome", true),
            priceCents: readPrice(i, "preco")!,
            categoryId: i.options.getString("categoria", true),
            deliveryType,
            stockMode,
            stockCount: quantity ?? 0,
            description: i.options.getString("descricao"),
            imageUrl: photo ? await storeProductPhoto(i.client, i.options.getString("nome", true), photo) : i.options.getString("imagem_url"),
          },
          i.user.id,
        );

        let active = false;
        let warning = "";
        if (i.options.getBoolean("ativo")) {
          try {
            await setProductActive(product.id, true, i.user.id);
            active = true;
          } catch (err) {
            if (!isAppError(err)) throw err;
            warning = `\n⚠️ O produto foi criado, mas **não foi ativado**: ${err.userMessage}`;
          }
        }
        return productAdminScreen(product.id, {
          kind: warning ? "warning" : "success",
          text: `✅ Produto **${product.name}** criado${active ? " e ativado" : ""}.${warning}${nextSteps(deliveryType, stockMode, active)}`,
        });
      }

      case "editar": {
        const input: UpdateProductInput = {};
        const name = i.options.getString("nome");
        const price = readPrice(i, "preco");
        const categoryId = i.options.getString("categoria");
        const imageUrl = i.options.getString("imagem_url");
        const photo = i.options.getAttachment("foto");
        const removeImage = i.options.getBoolean("remover_imagem");
        const productId = i.options.getString("produto", true);
        if (name !== null) input.name = name;
        if (price !== null) input.priceCents = price;
        if (categoryId !== null) input.categoryId = categoryId;
        if (imageUrl !== null) input.imageUrl = imageUrl;
        if (photo) input.imageUrl = await storeProductPhoto(i.client, (await getProductOrThrow(productId)).name, photo);
        if (removeImage) input.imageUrl = null;

        const product = await updateProduct(productId, input, i.user.id);
        const note =
          price !== null ? "\nO novo preço vale para pedidos novos; pedidos já criados mantêm o preço da compra." : "";
        return productAdminScreen(product.id, { kind: "success", text: `✅ Produto atualizado.${note}` });
      }

      case "promocao": {
        const productId = i.options.getString("produto", true);
        if (i.options.getBoolean("encerrar")) {
          await setProductPromo(productId, null, i.user.id);
          return productAdminScreen(productId, { kind: "success", text: "✅ Promoção encerrada: o preço voltou ao normal." });
        }
        const price = readPrice(i, "preco");
        const hours = i.options.getInteger("horas");
        if (price === null || hours === null) throw new ValidationError("Informe o preço da promoção e por quantas horas (ou encerrar:true).");
        const product = await setProductPromo(productId, { priceCents: price, hours }, i.user.id);
        return productAdminScreen(productId, {
          kind: "success",
          text: `🔥 Promoção ligada até ${discordTime(product.promoEndsAt!, "f")}. Os anúncios já mostram o preço novo e voltam ao normal sozinhos.`,
        });
      }

      case "status": {
        const active = i.options.getBoolean("ativo", true);
        const product = await setProductActive(i.options.getString("produto", true), active, i.user.id);
        return productAdminScreen(product.id, {
          kind: "success",
          text: active ? "🟢 Produto ativado: já aparece na loja." : "⚪ Produto desativado: não aparece mais na loja.",
        });
      }

      case "anunciar": {
        const productId = i.options.getString("produto", true);
        const product = await getProductOrThrow(productId);
        if (!product.active) throw new BusinessRuleError("Ative o produto antes de anunciar (botão **🟢 Ativar** no cartão do produto).");
        const choice = i.options.getString("marcar");
        const { url } = await publishProductPost(i.client, {
          productId,
          channelId: i.options.getChannel("canal", true).id,
          mention: choice === "everyone" || choice === "here" ? choice : null,
          actorId: i.user.id,
        });
        return productAdminScreen(productId, {
          kind: "success",
          text: `📢 Anúncio publicado: ${url}\nEle se atualiza sozinho quando o preço, a foto ou o estoque mudarem.`,
        });
      }

      case "ver":
        return productAdminScreen(i.options.getString("produto", true));

      case "listar":
        return productListScreen(i.options.getString("categoria") ?? undefined);

      case "remover": {
        if (!i.options.getBoolean("confirmar", true)) return messageView("info", "Remoção cancelada.");
        const product = await getProductOrThrow(i.options.getString("produto", true));
        await archiveProduct(product.id, i.user.id);
        return messageView(
          "success",
          `✅ **${product.name}** foi removido da loja e dos carrinhos. Pedidos antigos continuam no histórico.`,
        );
      }

      default:
        throw new ValidationError("Subcomando desconhecido.");
    }
  });
}
