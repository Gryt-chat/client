import { EMOJI_RUN } from "@gryt/ui";
import type { PhrasingContent, Root, Text } from "mdast";
import { useSyncExternalStore } from "react";
import type { Plugin } from "unified";
import { SKIP, visit } from "unist-util-visit";

export const packKey = (emoji: string): string => emoji.replace(/\uFE0F/g, "");

/** Reads the pack the Rust tool writes: "GEMJ", version, format, px, count, then key/offset/length rows and the images. */
export function readPack(buf: ArrayBuffer): { mime: string; index: Map<string, [number, number]> } {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== "GEMJ" || bytes[4] !== 1) throw new Error("not an emoji pack");
  const count = view.getUint32(8, true);
  const index = new Map<string, [number, number]>();
  const decoder = new TextDecoder();
  let at = 12;
  const rows: [string, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const len = bytes[at];
    const key = decoder.decode(bytes.subarray(at + 1, at + 1 + len));
    at += 1 + len;
    rows.push([key, view.getUint32(at, true), view.getUint32(at + 4, true)]);
    at += 8;
  }
  for (const [key, offset, length] of rows) index.set(key, [at + offset, length]);
  return { mime: bytes[5] === 1 ? "image/avif" : "image/webp", index };
}

let pack: { buf: ArrayBuffer; mime: string; index: Map<string, [number, number]> } | null = null;
let loading = false;
const urls = new Map<string, string>();
const listeners = new Set<() => void>();

function load(): void {
  if (loading || typeof window === "undefined") return;
  loading = true;
  fetch(new URL("emoji/fluent-color.pack", document.baseURI))
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then((buf) => {
      pack = { buf, ...readPack(buf) };
      for (const l of listeners) l();
    })
    .catch(() => {});
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  load();
  return () => listeners.delete(l);
}

/** The picture for one emoji, or null while the pack loads or when it has none, like the country flags. */
export function emojiImageUrl(emoji: string): string | null {
  if (!pack) return null;
  const key = packKey(emoji);
  const cached = urls.get(key);
  if (cached) return cached;
  const at = pack.index.get(key);
  if (!at) return null;
  const url = URL.createObjectURL(new Blob([pack.buf.slice(at[0], at[0] + at[1])], { type: pack.mime }));
  urls.set(key, url);
  return url;
}

/** True once the pack has loaded, which it starts doing the first time this is asked with `enabled`. */
export function useEmojiPackReady(enabled: boolean): boolean {
  return useSyncExternalStore(enabled ? subscribe : () => () => {}, () => enabled && pack !== null, () => false);
}

/** Marks each emoji in message text so the renderer can draw it from the pack. Code is never touched. */
export const remarkUnicodeEmoji: Plugin<[], Root> = () => (tree: Root) => {
  visit(tree, "text", (node: Text, index, parent) => {
    if (!parent || index === undefined) return;
    const parts: Text[] = [];
    let last = 0;
    for (const m of node.value.matchAll(EMOJI_RUN)) {
      if (m.index > last) parts.push({ type: "text", value: node.value.slice(last, m.index) });
      parts.push({ type: "text", value: m[0], data: { hName: "span", hProperties: { className: ["u-emoji"], "data-emoji": m[0] } } });
      last = m.index + m[0].length;
    }
    if (last === 0) return;
    if (last < node.value.length) parts.push({ type: "text", value: node.value.slice(last) });
    (parent.children as PhrasingContent[]).splice(index, 1, ...parts);
    return [SKIP, index + parts.length];
  });
};
