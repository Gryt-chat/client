import { EmojiImagesProvider } from "@gryt/ui";
import type { ReactNode } from "react";

import { useSettings } from "@/settings";

import { emojiImageUrl, useEmojiPackReady } from "../utils/emojiPack";

/** Draws Unicode emoji from Gryt's pack everywhere below it, unless the Emoji style setting is System. */
export function GrytEmoji({ children }: { children: ReactNode }) {
  const { emojiStyle } = useSettings();
  const ready = useEmojiPackReady(emojiStyle === "gryt");
  return <EmojiImagesProvider resolve={ready ? emojiImageUrl : null}>{children}</EmojiImagesProvider>;
}
