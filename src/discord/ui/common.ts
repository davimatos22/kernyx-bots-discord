// Avisos e mensagens simples, no mesmo visual das telas.
import type { View } from "../types.js";
import { card, text } from "./v2.js";
import { Colors } from "./theme.js";

export { button, row } from "./v2.js";

type NoticeKind = "success" | "error" | "warning" | "info";

const NOTICE_COLOR: Record<NoticeKind, number> = {
  success: Colors.success,
  error: Colors.danger,
  warning: Colors.warning,
  info: Colors.info,
};

export interface Notice {
  kind: NoticeKind;
  text: string;
}

/** Pequeno aviso colorido (ex.: "✅ Adicionado ao carrinho"). */
export function noticeCard(kind: NoticeKind, content: string) {
  return card(NOTICE_COLOR[kind], [text(content)]);
}

/** Mostra um aviso acima de uma tela. */
export function withNotice(view: View, notice?: Notice): View {
  if (!notice) return view;
  return { ...view, components: [noticeCard(notice.kind, notice.text), ...view.components] };
}

export function messageView(kind: NoticeKind, content: string): View {
  return { components: [noticeCard(kind, content)] };
}

/** Linha discreta para o comprador denunciar a loja ao Kernyx (só nos bots dos clientes do Kernyx). */
export function reportLine(url: string): string {
  return `-# Pagou e a loja não resolveu? [Denuncie ao Kernyx](${url}).`;
}
