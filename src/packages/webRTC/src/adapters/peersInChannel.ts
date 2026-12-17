type Client = { hasJoinedChannel?: boolean; voiceChannelId?: string; serverUserId?: string };

/** Who else is in the voice channel you're in: one entry per person, however many tabs they have. */
export function peersInChannel(clients: Record<string, Client>, channelId: string, selfSocketId: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const [id, c] of Object.entries(clients)) {
    if (id === selfSocketId || !c.hasJoinedChannel || c.voiceChannelId !== channelId) continue;
    out.add(c.serverUserId ?? id);
  }
  return out;
}

/** Who arrived and who left. Someone back while their leave is still `pending` is `back`, not an arrival. */
export function peerMoves(before: Set<string>, after: Set<string>, pending: ReadonlySet<string>) {
  const arrived = [...after].filter((p) => !before.has(p));
  return {
    joined: arrived.filter((p) => !pending.has(p)),
    back: arrived.filter((p) => pending.has(p)),
    left: [...before].filter((p) => !after.has(p)),
  };
}
