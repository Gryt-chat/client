import { useMemo, useSyncExternalStore } from "react";

import { getCustomEmojis, hasServerEmojis, onCustomEmojisChange } from "../utils/emojiData";

/** The server's own emoji as @gryt/ui's EmojiText wants them, name to picture URL. */
export function useCustomEmojiMap(): ReadonlyMap<string, string> {
  const customEmojis = useSyncExternalStore(onCustomEmojisChange, getCustomEmojis);
  return useMemo(() => new Map(customEmojis.flatMap((e) => (e.url ? [[e.name, e.url] as const] : []))), [customEmojis]);
}

/** One server's own emoji, and whether its list has arrived, read by host so a background server's update can't stand in. */
export function useServerEmojiMap(serverHost: string | undefined): { emojis: ReadonlyMap<string, string>; loaded: boolean } {
  const list = useSyncExternalStore(onCustomEmojisChange, () => getCustomEmojis(serverHost));
  const loaded = useSyncExternalStore(onCustomEmojisChange, () => !serverHost || hasServerEmojis(serverHost));
  const emojis = useMemo(() => new Map(list.flatMap((e) => (e.url ? [[e.name, e.url] as const] : []))), [list]);
  return { emojis, loaded };
}
