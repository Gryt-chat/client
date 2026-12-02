import { Select } from "@gryt/ui";
import { presetLabel } from "../packages/settings/src/components/audioSettings";
import { useEffect, useRef } from "react";

import { settingsInit } from "@/settings/src/hooks/settingsStorage";
import type { Channel } from "@/settings/src/types/server";

import { AudioSettings } from "../packages/settings/src/components/audioSettings";
import { type ChatMessage, MessageTimestamp, toDate } from "../packages/socket/src/components/chatUtils";
import { DiscordImportCard } from "../packages/socket/src/components/DiscordImportCard";
import { EmojiText } from "../packages/socket/src/components/EmojiText";
import { previewCache } from "../packages/socket/src/components/embedUtils";
import type { MemberInfo } from "../packages/socket/src/components/MemberSidebar";
import { SearchPanel } from "../packages/socket/src/components/SearchPanel";
import type { MessageSearchHit } from "../packages/socket/src/hooks/useMessageSearch";
import { trustEmbedHost } from "../packages/socket/src/lib/trustedEmbedHosts";
import { typeInput } from "./typing";

/** The server's answer for the Steam link, already in the client's cache, so the real card draws with no server. */
export const STEAM_URL = "https://store.steampowered.com/app/730/CounterStrike_2/";
previewCache.set(STEAM_URL, {
  url: STEAM_URL, title: "Counter-Strike 2", siteName: "Steam", favicon: null, themeColor: null, type: "website",
  description: "Free to play. The tactical shooter on Source 2, with smoke that reacts to grenades and sub-tick servers.",
  image: `${location.origin}/motion-assets/people/match-1.jpg`, imageWidth: 960, imageHeight: 540,
});
trustEmbedHost("store.steampowered.com");
export const YOUTUBE_URL = "https://youtu.be/_7Aj2wGxsA4";
trustEmbedHost("youtube-nocookie.com");
// The card unfolds a beat after the shot opens.
document.head.insertAdjacentHTML("beforeend", "<style>@keyframes teaser-unfold { from { clip-path: inset(0 0 100% 0); opacity: 0; transform: translateY(-10px) } to { clip-path: inset(0 0 0 0); opacity: 1; transform: none } } [data-unfold] .link-embed-container { animation: teaser-unfold .6s cubic-bezier(.2,.8,.2,1) .35s both }</style>");

/** The popup PinsButton opens, drawn in place: the real one portals to the page body, outside the camera. */
export function PinsPopup({ pins, nameOf }: { pins: ChatMessage[]; nameOf: (m: ChatMessage) => string }) {
  return (
    <div data-gryt="pins-list">
      <div className="px-3 py-2 text-sm font-semibold" style={{ borderBottom: "1px solid var(--gryt-neutral-6)", color: "var(--gryt-neutral-12)" }}>Pinned messages</div>
      {pins.map((m) => (
        <div key={m.message_id} className="block w-full px-3 py-2 text-left">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold" style={{ color: "var(--gryt-neutral-12)" }}>{nameOf(m)}</span>
            <MessageTimestamp date={toDate(m.created_at)} />
          </div>
          <div className="line-clamp-3 text-sm" style={{ color: "var(--gryt-neutral-11)", overflowWrap: "anywhere" }}>{m.text && <EmojiText text={m.text} />}</div>
        </div>
      ))}
    </div>
  );
}

const MARK = (text: string, q: string) => text.replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (s) => `\u0002${s}\u0003`);

/** Answers `chat:search` the way the server does, from a fixed set of messages. */
type Found = Pick<MessageSearchHit, "conversation_id" | "message_id" | "sender_server_id" | "created_at"> & { text: string };
function searchSocket(corpus: Found[]) {
  const handlers = new Map<string, (p: unknown) => void>();
  return {
    connected: true,
    emit: (event: string, p: { query: string; kind: "messages" | "files"; requestId: string }) => {
      if (event !== "chat:search") return;
      const q = p.query.toLowerCase();
      const items = p.kind === "files" ? [] : corpus.filter((c) => c.text.toLowerCase().includes(q)).map(({ text, ...c }) => ({ ...c, thread_id: null, thread_root_message_id: null, sender_display_name: null, snippet: MARK(text, p.query) }));
      setTimeout(() => handlers.get("chat:search:results")?.({ requestId: p.requestId, kind: p.kind, items, total: items.length, hasMore: false }), 60);
    },
    on: (event: string, cb: (p: never) => void) => handlers.set(event, cb as (p: unknown) => void),
    off: (event: string) => handlers.delete(event),
  };
}

/** The real search panel, typed into on the film clock. */
export function Search({ query, corpus, channels, members, at }: { query: string; corpus: Found[]; channels: Channel[]; members: MemberInfo[]; at: number }) {
  const socket = useRef(searchSocket(corpus)).current;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const input = root.current?.querySelector<HTMLInputElement>("[data-gryt=search-input]");
    const id = setTimeout(() => input && void typeInput(input, query, 80), at * 1000);
    return () => clearTimeout(id);
  }, [query, at]);
  return (
    <div ref={root} className="h-full">
      <SearchPanel socketConnection={socket as never} serverHost={location.host} serverName="Owl City" channels={channels} memberList={Object.fromEntries(members.map((m) => [m.serverUserId, m]))} focusNonce={0} onClose={() => {}} onOpen={() => {}} />
    </div>
  );
}

/** The import card mid-run, its counts climbing with the clock. */
export function DiscordImport({ t, peerName, peerAvatar }: { t: number; peerName: string; peerAvatar?: string }) {
  const u = Math.min(1, 0.42 + t * 0.06);
  const count = (total: number, lag = 0) => ({ done: Math.round(total * Math.max(0, u - lag)), total });
  return (
    <DiscordImportCard
      state={{ kind: "running", paused: false, messages: count(48_213), downloaded: count(3_406, 0.08), sent: count(48_213, 0.14), bytesPerSecond: 2_400_000 + 300_000 * Math.sin(t * 3), finishesAt: Date.now() + 9 * 60_000, limited: false, linksUntil: null, peerAdded: false }}
      peerName={peerName} peerAvatar={peerAvatar} onPause={() => {}} onAddMine={() => {}} onDismiss={() => {}} onDetails={() => {}}
    />
  );
}

// No settings hook runs in the film, so the audio page reads these starting values: Best quality, gate at 14%.
Object.assign(settingsInit, { rnnoiseEnabled: true, compressorEnabled: true, autoGainEnabled: false, eSportsModeEnabled: false, noiseGate: 14, micVolume: 100, micID: "mv7" });

// The meter's 60 ms CSS transition restarts every 33 ms sample and never lands on the film clock; the data is smoothed already.
document.head.insertAdjacentHTML("beforeend", '<style>[data-piece="voice-graph"] * { transition: none !important }</style>');

/** The real audio settings page, scrolled to the levels and fed the made-up voice in voiceStub. */
export function Audio({ skip }: { skip: number }) {
  return <div style={{ padding: "24px 32px", marginTop: -skip }}><AudioSettings /></div>;
}

/** The voice preset dropdown, closed, its value flicking through the presets on the hi-hat. */
export function PresetFlick({ t }: { t: number }) {
  const keys = ["quality", "low_latency", "esports", "custom"] as const;
  const key = keys[Math.max(0, Math.floor((t - 0.3) / 0.21333)) % keys.length];
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", gap: 10, padding: "0 28px" }}>
      <h2 style={{ margin: 0, fontSize: 18 }}>Voice preset</h2>
      <p style={{ margin: 0, fontSize: 13, color: "var(--gryt-muted)" }}>Pick how your voice is processed before it's sent.</p>
      <Select value={key} onValueChange={() => {}} options={keys.map((k) => ({ value: k, label: presetLabel(k) }))} />
    </div>
  );
}
