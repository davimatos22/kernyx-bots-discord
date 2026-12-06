import type {
  AttachmentBuilder,
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  ModalSubmitInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
  StringSelectMenuInteraction,
} from "discord.js";
import type { TopLevel } from "./ui/v2.js";

/**
 * Uma "tela" do bot no visual novo do Discord: cartões, textos e botões,
 * mais os arquivos anexados (ex.: a imagem do QR code PIX).
 */
export interface View {
  components: TopLevel[];
  files?: AttachmentBuilder[];
}

export interface SlashCommand {
  data: { name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
  autocomplete?(interaction: AutocompleteInteraction): Promise<void>;
}

type ComponentInteraction = ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;

/** Recebe a interação e os argumentos extraídos do customId (ex.: "cart:add:ID:1" → ["ID", "1"]). */
export type ComponentHandler<T extends ComponentInteraction = ComponentInteraction> = (
  interaction: T,
  args: string[],
) => Promise<void>;
