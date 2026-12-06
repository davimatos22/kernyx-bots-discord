// Quais canais são canais de carrinho e de quem (em memória, para responder rápido).
const owners = new Map<string, string>();

export function setCartChannelOwner(channelId: string, discordId: string): void {
  owners.set(channelId, discordId);
}

export function removeCartChannelOwner(channelId: string): void {
  owners.delete(channelId);
}

/** Dono do canal de carrinho (Discord ID), ou null se o canal não for de carrinho. */
export function cartChannelOwner(channelId: string | null | undefined): string | null {
  return channelId ? (owners.get(channelId) ?? null) : null;
}
