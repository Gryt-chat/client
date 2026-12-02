import { Avatar, BAR_BUTTON_STYLE, BAR_SOLO_CLASS, CallControlButton, controlState, createGrytTheme, grytPresets, grytTheme, grytThemeToOptions, IconButton, LEAVE_CLASS, SPLIT_BUTTON_CLASS, SplitArrow, SplitControl } from "@gryt/ui";
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useState } from "react";

import { GeneratedServerIcon } from "@/common";
import type { Channel, SidebarItem } from "@/settings/src/types/server";

import { PiCameraFill, PiChatsTeardropFill, PiChatTeardropTextFill, PiMicrophoneFill, PiMicrophoneSlashFill, PiMonitorArrowUpFill, PiPlus, PiSignOutFill, PiSpeakerHighFill } from "../lib/icons";
import { ChannelList } from "../packages/socket/src/components/ChannelList";
import { ChatEditor } from "../packages/socket/src/components/ChatEditor";
import { EmojiPickerContent } from "../packages/socket/src/components/EmojiPicker";
import { IncomingCallCard } from "../packages/socket/src/components/IncomingCallCard";
import { ThreadPanel } from "../packages/socket/src/components/ThreadPanel";
import { MemberSidebar } from "../packages/socket/src/components/MemberSidebar";
import { ServerHeader } from "../packages/socket/src/components/ServerHeader";
import { avatarOf, Forum, type Line, Messages } from "./examples";
import { getCustomEmojis, setCustomEmojis } from "../packages/socket/src/utils/emojiData";
import type { Clients } from "@/socket/src/types/clients";

import { Audio, DiscordImport, PinsPopup, Search, YOUTUBE_URL, PresetFlick } from "./features";
import { Card, FRIENDS, ME, Typing } from "./people";
import { RoleEditor } from "./roles";
import { VoiceGrid } from "./voice";
import EDIT from "./plateCuts.json";
import { useFrame } from "./stage";

/**
 * The Reel as a car edit: the client lies finished on a plate, and almost-still shots from different angles cut on
 * the beat of LEGACY (slowed down), 93.9 BPM. Its drop lands on beat 8 here.
 */
export const PW = 1080, PH = 1920;
const BEAT = 60 / 93.9;
const P = 1600;

const clamp = (v: number, a = 0, c = 1) => Math.min(c, Math.max(a, v));
const easeOut = (u: number) => 1 - Math.pow(1 - u, 3);

/** Cards made in cards.html: each is a member with their own picture, banner and style. */
type Saved = { slug: string; nickname: string; status: string; statusLine: string; bio: string; pronouns: string; cardStyle: object; avatarFileId?: string; bannerFileId?: string; avatarVideo?: boolean; bannerVideo?: boolean };
const SAVED: Saved[] = await fetch("/motion-assets/cards/cards.json").then((r) => (r.ok ? r.json() : [])).catch(() => []);
// Cards saved twice under one name get a spare person, so the member list and flick show each once.
const SPARE: [string, string, string, string][] = [["Echo", "Back from the gym", "Only plays support.", "he/him"], ["Biscuit", "Feeding the cat", "The cat is the real admin.", "she/her"], ["Marlow", "Listening in", "Mostly lurks, sometimes talks.", "he/him"], ["Quill", "Writing the patch notes", "Keeps the changelog honest.", "they/them"], ["Rune", "Raid at 8", "Tank main since forever.", "he/him"], ["Clover", "Lucky streak", "Wins every giveaway somehow.", "she/her"], ["Atlas", "Travelling", "Plays from wherever the Wi-Fi works.", "he/him"], ["Indigo", "Making a playlist", "Runs the music bot.", "they/them"], ["Fennel", "Cooking stream", "Feeds everyone in the call.", "he/him"], ["Thistle", "Speedrunning", "Knows every skip.", "she/her"], ["Pixel", "Drawing emotes", "Made half the server's emoji.", "they/them"], ["Drift", "Sim racing", "Brings the wheel to LAN.", "he/him"]];
SAVED.forEach((c, i) => {
  if (SAVED.findIndex((o) => o.nickname === c.nickname) === i) return;
  while (SPARE.length && SAVED.some((o) => o.nickname === SPARE[0][0])) SPARE.shift();
  const [nickname, statusLine, bio, pronouns] = SPARE.shift() ?? [`${c.nickname} ${i}`, c.statusLine, c.bio, c.pronouns];
  Object.assign(c, { nickname, statusLine, bio, pronouns });
});
// Roles for the member list, highest first. King is the server owner.
const ROLES = [
  { id: "king", name: "King", color: "#f2c45a", rank: 100, permissions: [], isSystem: false },
  { id: "radiant", name: "Radiant", color: "#ff4655", rank: 80, permissions: [], isSystem: false },
  { id: "awesome", name: "Awesome", color: "#b98cff", rank: 60, permissions: [], isSystem: false },
  { id: "crew", name: "Crew", color: "#3ad1c6", rank: 40, permissions: [], isSystem: false },
];
(globalThis as { __teaserRoles?: typeof ROLES }).__teaserRoles = ROLES;
const ROLE_OF: Record<string, string> = { basil: "king", itachi: "radiant", wren: "radiant", rune: "radiant", maple: "awesome", juniper: "awesome", marlow: "awesome", saffron: "awesome", kestrel: "crew", nova: "crew", comet: "crew", moss: "crew" };
const BOT = { serverUserId: "u-bot-owlbot", nickname: "Owlbot", status: "online", statusLine: "Posting patch notes", isBot: true, identityTier: "bot", isMuted: false, isDeafened: false, color: "#968ff8", isConnectedToVoice: false, hasJoinedChannel: false, streamID: "", role: "crew", roles: ["crew"], avatarFileId: "logo.svg" } as unknown as (typeof FRIENDS)[number];
const SAVED_MEMBERS = SAVED.map((c) => ({
  serverUserId: `u-card-${c.slug}`, nickname: c.nickname, status: ROLE_OF[c.slug] === "king" ? "online" : c.status, statusLine: c.statusLine || undefined, bio: c.bio || undefined, pronouns: c.pronouns || null,
  isMuted: false, isDeafened: false, color: "#968ff8", isConnectedToVoice: false, hasJoinedChannel: false, streamID: "", role: ROLE_OF[c.slug] ?? "member", roles: ROLE_OF[c.slug] ? [ROLE_OF[c.slug]] : undefined,
  cardStyle: c.cardStyle, avatarFileId: c.avatarFileId, bannerFileId: c.bannerFileId, avatarVideo: c.avatarVideo, bannerVideo: c.bannerVideo,
})) as unknown as (typeof FRIENDS)[number][];
/** The film's regulars become the people on the saved cards, with their names, pictures and cards, everywhere they appear. */
const STAND_INS: Record<string, string> = { Carlo: "kestrel", Leo: "wren", Justin: "saffron", Anise: "juniper", Weaver: "pepper", Sable: "nova", "Al-JackEson": "hazel", TechnicSolution: "rook", Leon: "basil", Jukebox: "moss" };
const NAMES: Record<string, string> = {};
for (const f of FRIENDS) {
  const c = SAVED.find((s) => s.slug === STAND_INS[f.nickname]);
  if (!c) continue;
  NAMES[f.nickname] = c.nickname;
  Object.assign(f, { nickname: c.nickname, status: c.status, statusLine: c.statusLine || undefined, bio: c.bio || undefined, pronouns: c.pronouns || null, cardStyle: c.cardStyle, avatarFileId: c.avatarFileId, bannerFileId: c.bannerFileId, avatarVideo: c.avatarVideo, bannerVideo: c.bannerVideo, avatarWorn: undefined, isBot: false, identityTier: undefined });
}
const nm = (name: string) => NAMES[name] ?? name;
// Everyone but the two real people with their own pictures.
const CAST = FRIENDS.filter((f) => f.nickname !== "Sivert" && f.nickname !== "Pingy");
const CARD_MEMBER = {
  ...CAST.find((f) => f.nickname === nm("Sable"))!, statusLine: "Movie night in the lounge", bio: "Owl City regular",
  cardStyle: { fill: "solid", c1: "#2a2350", pattern: "emoji", cover: "card", pScale: 123, pRotate: 7, pOpacity: 40, pSeed: 29621, pEmoji: "server:Peace", pLayer: "front", edge: 3 },
} as (typeof FRIENDS)[number];
const ch = (id: string, name: string, extra: Partial<Channel> = {}): Channel => ({ id, name, type: "text", layout: "chat", ...extra });
const CHANNELS: Channel[] = [ch("general", "general"), ch("memes", "memes"), ch("movie-picks", "movie-picks"), ch("ideas", "ideas", { layout: "forum" }), ch("lounge", "lounge", { type: "voice" }), ch("ranked", "ranked", { type: "voice" })];
const ITEMS: SidebarItem[] = CHANNELS.map((c, i) => ({ id: `i-${c.id}`, kind: "channel", channelId: c.id, position: (i + 1) * 10 }));
// The theme wall: a full server's channel list, every kind of channel, in folders.
const WALL: [string, Channel[]][] = [
  ["Chat", [ch("announcements", "announcements", { automated: true }), ch("general", "general"), ch("memes", "memes")]],
  ["Forums", [ch("ideas", "ideas", { layout: "forum" }), ch("bug-reports", "bug-reports", { layout: "forum" })]],
  ["Voice", [ch("lounge", "lounge", { type: "voice" }), ch("ranked", "ranked", { type: "voice" }), ch("movie-night", "movie night", { type: "voice" }), ch("afk", "afk", { type: "voice" })]],
];
const WALL_CHANNELS = WALL.flatMap(([, cs]) => cs);
const WALL_ITEMS: SidebarItem[] = WALL.flatMap(([label, cs], f) => [
  { id: `f-${f}`, kind: "folder", label, position: (f + 1) * 100 } as SidebarItem,
  ...cs.map((c, i) => ({ id: `w-${c.id}`, kind: "channel", channelId: c.id, parentItemId: `f-${f}`, position: (f + 1) * 100 + i + 1 }) as SidebarItem),
]);
const CAT = { attachments: ["hello-cat.png"], enriched_attachments: [{ file_id: "hello-cat.png", mime: "image/png", size: 95_000, original_name: "hello.png", width: 368, height: 324, has_thumbnail: false, local_url: `${location.origin}/motion-assets/people/hello-cat.png` }] } as Partial<Line>;
const LINES: Line[] = [
  { id: "p0", who: nm("Anise"), text: "anyone up for movie night? 🍿", min: 0 },
  { id: "p1", who: nm("Weaver"), text: null, min: 1, ...CAT },
  { id: "p2", who: nm("Justin"), text: "save me a spot in the lounge :catJAM:", min: 3, reactions: [{ src: ":KEKW:", amount: 2, users: ["a", "b"] }] },
  { id: "p3", who: nm("Leo"), text: "me! dinner first, then **ranked**", min: 4 },
];
const POLL = { question: "What are we watching tonight?", options: [{ text: "Spirited Away", count: 7 }, { text: "The Thing", count: 4 }, { text: "Paddington 2", count: 9 }], multi: false, anonymous: false, ends_at: null, allowed_roles: null, closed: false, voter_count: 20, mine: [2] };
const MOVIES: Line[] = [
  { id: "m0", who: nm("Anise"), text: "ok we need to pick before 9", min: 0 },
  { id: "m1", who: nm("Carlo"), text: "poll it is 🍿", min: 1, poll: POLL } as Line,
  { id: "m2", who: nm("Justin"), text: "paddington 2 is a perfect film and I will not be taking questions", min: 2, reactions: [{ src: "🔥", amount: 6, users: ["a", "b", "c", "d", "e", "f"] }] },
];
const MEMES: Line[] = [
  { id: "e0", who: nm("Leo"), text: ":catJAM::vibecat::kitty_dance:", min: 0 },
  { id: "e1", who: nm("Justin"), text: "when the lobby finally fills up", min: 1, ...CAT },
  { id: "e2", who: nm("Carlo"), text: ":KEKW:", min: 2, reactions: [{ src: ":catJAM:", amount: 5, users: ["a", "b", "c", "d", "e"] }, { src: ":KEKW:", amount: 3, users: ["a", "b", "c"] }, { src: ":vibecat:", amount: 2, users: ["a", "b"] }, { src: ":Approve:", amount: 4, users: ["a", "b", "c", "d"] }, { src: "🔥", amount: 6, users: ["a", "b", "c", "d", "e", "f"] }] },
];
const ZIP = { attachments: ["owl-city-maps.zip"], enriched_attachments: [{ file_id: "owl-city-maps.zip", mime: "application/zip", size: 3_221_225_472, original_name: "owl-city-maps.zip", has_thumbnail: false }] } as Partial<Line>;
const pic = (n: number) => ({ file_id: `pic-${n}.jpg`, mime: "image/jpeg", size: 64_000, original_name: `pic-${n}.jpg`, width: 960, height: 540, has_thumbnail: false, local_url: `${location.origin}/motion-assets/people/pic-${n}.jpg` });
const GALLERY = { attachments: [1, 2, 3, 4].map((n) => `pic-${n}.jpg`), enriched_attachments: [1, 2, 3, 4].map(pic) } as Partial<Line>;
const FILES: Line[] = [
  { id: "g0", who: nm("Justin"), text: "clips from last night", min: 0, ...GALLERY },
  { id: "f0", who: nm("Leo"), text: "map pack for saturday, every map we play", min: 0, ...ZIP },
  { id: "f1", who: nm("Carlo"), text: "3 gigs?? downloading now", min: 1, reactions: [{ src: ":catJAM:", amount: 3, users: ["a", "b", "c"] }] },
];
const LINKS: Line[] = [...LINES.slice(0, 3), { id: "l0", who: nm("Leo"), text: `absolute banger, love this song by Aviations ${YOUTUBE_URL}`, min: 5 }];
const PINS: Line[] = [
  { id: "n0", who: nm("Anise"), text: "House rules: be nice, and no spoilers until the credits 🍿", min: 0, pinned: true },
  { id: "n1", who: nm("Leo"), text: "LAN is Saturday at 14:00, bring your own headset", min: 2, pinned: true },
  { id: "n2", who: nm("Justin"), text: "I'll bring the extra chairs", min: 3 },
  { id: "n3", who: nm("Carlo"), text: "Server list for movie night is in #movie-picks", min: 4, pinned: true },
];
type Chat = "general" | "movies" | "memes" | "files" | "links" | "pins";
const CHAT_CHANNEL: Record<Chat, string> = { general: "general", movies: "movie-picks", memes: "memes", files: "general", links: "general", pins: "general" };
const CHAT_LINES: Partial<Record<Chat, Line[]>> = { movies: MOVIES, memes: MEMES, files: [...LINES, ...FILES], links: LINKS, pins: PINS };
const ago = (days: number, min: number) => new Date(Date.now() - days * 86_400_000 - min * 60_000).toISOString();
const by = (name: string) => CAST.find((f) => f.nickname === nm(name))!.serverUserId;
const FOUND = [
  { conversation_id: "general", message_id: "s1", sender_server_id: by("Leo"), created_at: ago(0, 12), text: "me! dinner first, then ranked" },
  { conversation_id: "general", message_id: "s2", sender_server_id: by("Carlo"), created_at: ago(0, 40), text: "Ranked at 8? we need one more" },
  { conversation_id: "memes", message_id: "s3", sender_server_id: by("Anise"), created_at: ago(1, 30), text: "finally hit Gold in ranked 🎉" },
  { conversation_id: "general", message_id: "s4", sender_server_id: by("Weaver"), created_at: ago(1, 95), text: "no ranked for me tonight, the Wi-Fi is cursed" },
  { conversation_id: "movie-picks", message_id: "s5", sender_server_id: by("Justin"), created_at: ago(2, 10), text: "movie first, ranked after?" },
];
const SIVERT = FRIENDS.find((f) => f.nickname === "Sivert")!, PINGY = FRIENDS.find((f) => f.nickname === "Pingy")!;
const styled = (name: string, cardStyle: object, extra: object = {}) => ({ ...CAST.find((f) => f.nickname === name)!, cardStyle, ...extra }) as (typeof FRIENDS)[number];
/** Profile cards in different styles: the built-in ones, an emoji pattern, and a video banner. */
const CARDS: Record<string, (typeof FRIENDS)[number]> = {
  card: CARD_MEMBER,
  "card-sivert": SIVERT,
  "card-pingy": PINGY,
  "card-harbour": styled(nm("Weaver"), { fill: "gradient", c1: "#1d4e89", c2: "#3fb6a8", angle: 135, pattern: "contours" }, { statusLine: "Fixing the Wi-Fi again" }),
  "card-night": styled(nm("Leo"), { fill: "gradient", c1: "#0b0b12", c2: "#5b2a86", angle: 160, pattern: "weave", fade: "banner" }, { statusLine: "ranked after dinner" }),
  "card-fingerprint": styled(nm("Leon"), { fill: "gradient", c1: "#7a1020", c2: "#3b2a80", angle: 135, pattern: "gryt-faces" }, { identityTier: "local", identityFingerprint: "lFwPHTDAnLbmGhGINbnBiv8-RVonA8WlPVDdYX9DuUq" }),
  "card-signal": styled(nm("Anise"), { fill: "solid", c1: "#ffd400", c2: "#ffd400", pattern: "dots", cover: "card" }, { statusLine: "movie night host" }),
};
const EMOJIS = ["52_CryCat", "95_crythumbsup", "Approve", "Downvote", "Fight", "Flowersforyou", "Give", "Glasses", "Hungry", "InLove", "KEKW", "KEKWait", "LickingScreen", "MoneyHands", "NoBrain", "Noodles", "Peace", "Plotting", "RedCard", "Ring", "SadQueen", "Shocked", "Stinky", "Wassup", "cardrip", "catJAM", "cat_dead", "cat_sus", "cat_whaaa", "catkiss", "goofy_ah_cat", "gryt", "kitty_ahhh", "kitty_blush", "kitty_dance", "kitty_wiggle", "okcat", "plink", "pumpkinscratchhead", "staring_cat", "thevoices", "upvote", "vibecat", "whyucrying"];
setCustomEmojis(EMOJIS.map((name) => ({ name, file_id: "" })), location.host);
for (const em of getCustomEmojis(location.host)) em.url = `${location.origin}/motion-assets/emoji/${em.name}.webp`;
/** Who joins the lounge, one per beat, during the channel list shot. */
const JOINERS = [ME, ...CAST.filter((f) => ["Carlo", "Leo", "Justin", "Anise"].map(nm).includes(f.nickname))];
const NEW_LINE: Line = { id: "p5", who: nm("Carlo"), text: "lobby's open, hop in 🎧", min: 5 };
const PANEL: CSSProperties = { borderRadius: 20, background: "var(--gryt-neutral-3)" };

type Piece = { id: string; x: number; y: number; z?: number; w: number; h: number; node?: ReactNode; style?: CSSProperties; shadow?: boolean; show?: number };

/** When the live bits happen, in content seconds; a shot's clip starts at its `from`. */
const INCOMING = 0.4;
const POPOVER: CSSProperties = { borderRadius: 16, background: "var(--gryt-neutral-2)", boxShadow: "0 0 0 1px var(--gryt-neutral-6), 0 24px 60px rgba(0,0,0,.45)", overflow: "hidden" };
type Extra = "picker" | "incoming" | "thread" | "wall" | "role-editor" | "pins" | "search" | "discord-import" | "voice-graph" | "presets";
const MUTE = 12.9, UNMUTE = 13.7, SHARE_ON = 14.3;
const JOIN = 5.5, TYPING = 9.25, SENT = 9.9, REACT = 10.15, CARD = 21.55, END_AT = 30;
const ROW = 70;

type View = "chat" | "call" | "share" | "forum";
const CHANNEL_OF: Record<View, string> = { chat: "general", call: "lounge", share: "lounge", forum: "ideas" };

/** One client at 1440×900 as it lays itself out, centred on the plate. Each feature opens where it lives. */
function pieces(t: number, view: View, chat: Chat = "general", card = "card", extra?: Extra, opened?: { member: (typeof FRIENDS)[number]; y: number }): Piece[] {
  const sent = easeOut(clamp((t - SENT) / 0.4));
  const joined = JOINERS.slice(0, clamp(Math.floor((t - JOIN) / 0.45) + 1, 0, JOINERS.length));
  const clients: Clients = Object.fromEntries(joined.map((m, i) => [`c-${i}`, { serverUserId: m.serverUserId, nickname: m.nickname, isMuted: false, isDeafened: false, color: "#968ff8", streamID: `s-${i}`, hasJoinedChannel: true, voiceChannelId: extra === "wall" && i >= 3 ? "ranked" : "lounge", isConnectedToVoice: true, isAFK: false }])) as Clients;
  const n = clamp(Math.floor((t - REACT) / 0.15) + 1, 0, 4);
  const reactions = [n > 0 && { src: ":catJAM:", amount: Math.min(n, 3), users: ["a", "b", "c"].slice(0, Math.min(n, 3)) }, n > 3 && { src: "🔥", amount: 1, users: ["d"] }].filter(Boolean);
  const names = JOINERS.map((m) => m.nickname);
  const head = view === "chat" ? <Head name={CHAT_CHANNEL[chat]} icon="chat" /> : view === "forum" ? <Head name="ideas" icon="forum" /> : <Head name="lounge" icon="voice" />;
  return [
    { id: "rail", x: -684, y: 0, w: 40, h: 827, shadow: false, node: <Rail /> },
    { id: "header", x: -548, y: -380, w: 200, h: 66, node: <ServerHeader serverName="Owl City" serverHost="motion.gryt" onLeave={() => {}} role="owner" canManageChannels onOpenSettings={() => {}} onOpenInvites={() => {}} /> },
    { id: "channels", x: -548, y: 38, w: 200, h: 751, shadow: false, style: { padding: "8px 6px 0" }, node: <ChannelList channels={extra === "wall" ? WALL_CHANNELS : CHANNELS} items={extra === "wall" ? WALL_ITEMS : ITEMS} serverHost={location.host} clients={clients} members={JOINERS as never} currentChannelId={view === "call" || view === "share" ? "lounge" : ""} currentServerConnected={null} showVoiceView={view === "call" || view === "share"} isConnecting={false} selectedChannelId={view === "chat" ? CHAT_CHANNEL[chat] : CHANNEL_OF[view]} onChannelClick={() => {}} clientsSpeaking={{}} /> },
    { id: "chat-bg", x: 28, y: 0, w: 920, h: 827, style: PANEL },
    { id: "chat-head", x: 28, y: -386, w: 896, h: 41, shadow: false, node: head },
    { id: "msgs", x: 28, y: -20, w: 896, h: 680, shadow: false, show: view === "chat" ? 1 : 0, style: { display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: "0 12px 8px" }, node: (
      <div data-unfold={chat === "links" ? "" : undefined} style={{ transform: `translateY(${sent > 0 ? (1 - sent) * ROW : 0}px)` }}>
        <Messages serverHost={location.host} lines={CHAT_LINES[chat] ?? (sent > 0 ? [...LINES, { ...NEW_LINE, reactions: reactions as never }] : LINES)} />
      </div>
    ) },
    { id: "typing", x: 28, y: 336, w: 896, h: 26, shadow: false, show: t >= TYPING && t < SENT && view === "chat" && chat === "general" ? 1 : 0, node: <Typing who={[CAST.find((f) => f.nickname === nm("Carlo"))!]} /> },
    { id: "composer", x: 28, y: 379, w: 896, h: 46, shadow: false, show: view === "chat" ? 1 : 0, node: <ChatEditor placeholder={`Message #${CHAT_CHANNEL[chat]}`} onSend={() => {}} serverHost={location.host} /> },
    { id: "voice", x: 28, y: 20, w: 896, h: 760, shadow: false, show: view === "call" || view === "share" ? 1 : 0, node: view === "call" ? <VoiceGrid people={names.slice(0, 4)} cams={names.slice(0, 1)} /> : view === "share" ? <VoiceGrid people={names.slice(0, 4)} cams={names.slice(0, 1)} share={{ src: "/motion-assets/cs2-120.mp4", title: `${nm("Justin")} · Counter-Strike 2` }} /> : null },
    ...(extra === "presets" ? [{ id: "presets", x: 28, y: 0, z: 30, w: 460, h: 820, style: PANEL, node: <PresetFlick t={t} /> } as Piece] : []),
    ...(extra === "voice-graph" ? [{ id: "voice-graph", x: 28, y: 0, z: 30, w: 480, h: 1000, style: { ...PANEL, overflow: "hidden" }, node: <Audio skip={900} /> } as Piece] : []),
    ...(extra === "pins" ? [{ id: "pins", x: 300, y: -230, z: 30, w: 320, h: 250, style: POPOVER, node: <PinsPopup pins={PINS.filter((l) => l.pinned).map((l) => ({ message_id: l.id, text: l.text, created_at: new Date(Date.UTC(2026, 10, 6, 20, l.min)).toISOString(), sender_server_id: l.who }) as never)} nameOf={(m) => m.sender_server_id} /> } as Piece] : []),
    ...(extra === "search" ? [{ id: "search", x: 514, y: 0, z: 4, w: 380, h: 827, style: { borderRadius: 20, boxShadow: "0 0 0 1px var(--gryt-neutral-5)" }, node: <Search query="ranked" at={0.3} corpus={FOUND} channels={CHANNELS} members={CAST} /> } as Piece] : []),
    ...(extra === "discord-import" ? [{ id: "discord-import", x: 604, y: -220, z: 30, w: 300, h: 330, style: { ...POPOVER, padding: 12 }, node: <DiscordImport t={t} peerName={nm("Carlo")} peerAvatar={avatarOf(nm("Carlo"))} /> } as Piece] : []),
    ...(extra === "role-editor" ? [{ id: "role-editor", x: 28, y: 0, z: 30, w: 896, h: 760, style: { ...PANEL, overflow: "auto" }, node: <RoleEditor /> } as Piece] : []),
    { id: "voicebar", x: 28, y: 370, w: 896, h: 64, shadow: false, show: view === "call" || view === "share" ? 1 : 0, node: <VoiceBar muted={t >= MUTE && t < UNMUTE} sharing={view === "share" || t >= SHARE_ON} /> },
    { id: "forum", x: 28, y: 20, w: 896, h: 760, shadow: false, show: view === "forum" ? 1 : 0, node: view === "forum" ? <Forum /> : null },
    { id: "members", x: 604, y: 0, w: 200, h: 827, style: PANEL, node: <MemberSidebar members={[ME, ...SAVED_MEMBERS, BOT, SIVERT, PINGY].filter((m, i, all) => all.findIndex((o) => o.nickname === m.nickname) === i) as never} currentServerConnected={null} serverHost={location.host} currentServerUserId="u-me" width={200} /> },
    { id: "picker", x: 244, y: 90, z: 30, w: 440, h: 520, show: extra === "picker" ? 1 : 0, style: POPOVER, node: extra === "picker" ? <EmojiPickerContent onSelect={() => {}} serverHost={location.host} autoFocusSearch={false} /> : null },
    { id: "incoming", x: 560, y: 313, z: 40, w: 320, h: 200, shadow: false, show: extra === "incoming" ? clamp((t - INCOMING) / 0.3) : 0, node: extra === "incoming" ? <IncomingCallCard call={{ conversation_id: "dm-pingy", from: { server_user_id: "u-pingy", nickname: "Pingy" }, expires_at: Date.now() + 60_000 }} title="Pingy" avatarUrl={avatarOf("Pingy")} onAccept={() => {}} onDecline={() => {}} /> : null },
    { id: "thread", x: 268, y: 0, z: 4, w: 440, h: 827, style: { ...PANEL, boxShadow: "0 0 0 1px var(--gryt-neutral-5)" }, show: extra === "thread" ? 1 : 0, node: extra === "thread" ? <Thread /> : null },
    ...(opened ? [{ id: "opened", x: OPENED_X, y: opened.y, z: 40, w: 320, h: 420, style: { borderRadius: 20, display: "flex", flexDirection: "column", justifyContent: "center" }, node: <Card member={opened.member} /> } as Piece] : []),
    { id: "card", x: 340, y: -150, z: 40, w: 320, h: 420, style: { borderRadius: 20 }, show: !opened && t >= CARD ? clamp((t - CARD) / 0.25) : 0, node: <Card member={CARDS[card] ?? CARD_MEMBER} /> },
  ];
}

type Cam = { x: number; y: number; z: number; dist: number; pan: number; tilt: number; roll: number };
type V3 = [number, number, number];
type Pair = [number, number];
/** One spot in the client and the one move the camera makes on it: a turn about the screen's up axis (`pan`), a tilt,
 *  a dolly (`dist`) or a slide (`at` to `to`). `roll` is a fixed dutch angle. `from` is the content time the clip starts at. */
type Shot = { len?: number; id: string; at: V3; to?: V3; dist: Pair; pan: Pair; tilt: Pair; roll?: number; view?: View; from?: number; theme?: string; chat?: Chat; card?: string; extra?: Extra; aim?: Aim };
/** What the camera centres on, measured in the page: a piece, and the elements inside it to frame. */
type Aim = { piece: string; pick: (root: HTMLElement) => HTMLElement[] };
/** How long every clip runs; the edit takes any stretch of it. */
export const CLIP_LEN = EDIT.clipLen;
const BASE: Shot[] = [
  { id: "wide", at: [0, 0, 0], dist: [2100, 1900], pan: [-18, -6], tilt: [32, 28], roll: -2 },
  { id: "mid", at: [60, 0, 0], to: [-20, 0, 0], dist: [1400, 1380], pan: [10, 8], tilt: [26, 26], roll: 2, from: 12 },
  { id: "rail", at: [-660, -280, 0], to: [-660, -40, 0], dist: [560, 540], pan: [-14, -14], tilt: [30, 28], roll: -3 },
  { id: "header", at: [-548, -380, 0], dist: [680, 470], pan: [12, 16], tilt: [28, 26] },
  { id: "channels", at: [-548, -320, 0], to: [-548, -150, 0], dist: [600, 580], pan: [-12, -16], tilt: [30, 30], roll: 2 },
  { id: "wall", at: [-548, 20, 0], to: [-548, 60, 0], dist: [760, 740], pan: [-4, -7], tilt: [10, 9], extra: "wall", from: 8 },
  { id: "joins", at: [-548, -15, 0], dist: [560, 520], pan: [20, 6], tilt: [28, 26] },
  { id: "image", at: [-180, -40, 0], dist: [780, 560], pan: [-10, -4], tilt: [26, 24], roll: -2 },
  { id: "typing", at: [-260, 260, 0], to: [-190, 260, 0], dist: [620, 600], pan: [12, 12], tilt: [26, 24] },
  { id: "reactions", at: [-330, 300, 0], dist: [460, 400], pan: [-22, -6], tilt: [30, 28], roll: 2 },
  { id: "composer", at: [-40, 370, 0], to: [-120, 370, 0], dist: [560, 540], pan: [-8, -8], tilt: [38, 34] },
  { id: "call", at: [28, 20, 0], dist: [1000, 960], pan: [-18, 8], tilt: [26, 24] },
  { id: "call-tile", at: [-200, -170, 0], dist: [720, 500], pan: [10, 14], tilt: [24, 22], roll: -2 },
  { id: "call-tile-2", at: [250, 200, 0], dist: [560, 540], pan: [20, 4], tilt: [24, 22] },
  { id: "share-pill", at: [-330, -260, 0], dist: [780, 470], pan: [12, 8], tilt: [24, 22], view: "share", from: 15 },
  { id: "role-editor", at: [-140, -120, 0], to: [-80, -120, 0], dist: [900, 860], pan: [10, 6], tilt: [24, 22], extra: "role-editor" },
  { id: "roles", at: [604, -230, 0], to: [604, -170, 0], dist: [640, 600], pan: [-14, -10], tilt: [24, 22] },
  { id: "speaking", at: [120, 290, 0], to: [170, 290, 0], dist: [540, 500], pan: [-10, -6], tilt: [22, 20], view: "share", from: 15 },
  { id: "voice-wide", at: [28, 20, 0], dist: [1250, 1150], pan: [-14, -8], tilt: [24, 22], roll: 1, view: "share", from: 15 },
  { id: "share", at: [-60, -110, 0], to: [60, -110, 0], dist: [900, 880], pan: [-6, -6], tilt: [22, 20], roll: 2, view: "share", from: 15 },
  { id: "forum", at: [-150, -300, 0], to: [-150, -90, 0], dist: [700, 680], pan: [-14, -12], tilt: [28, 26], view: "forum", from: 18 },
  { id: "members", at: [604, -320, 0], to: [604, -60, 0], dist: [600, 580], pan: [16, 14], tilt: [28, 26], roll: -2 },
  { id: "card", at: [340, -150, 40], dist: [900, 860], pan: [-26, -14], tilt: [30, 28], from: 21.4, aim: { piece: "card", pick: (r) => [r.firstElementChild as HTMLElement] } },
  { id: "poll", at: [-200, 60, 0], to: [-200, 180, 0], dist: [720, 680], pan: [12, 10], tilt: [28, 26], chat: "movies" },
  { id: "emojis", at: [-300, -230, 0], dist: [620, 460], pan: [-14, -8], tilt: [28, 26], roll: 2, chat: "memes" },
  { id: "emoji-reacts", at: [-300, 350, 0], to: [-250, 350, 0], dist: [480, 460], pan: [16, 16], tilt: [30, 28], chat: "memes" },
  { id: "gallery", aim: { piece: "msgs", pick: (r) => [...r.querySelectorAll<HTMLImageElement>("img")].filter((i) => i.src.includes("pic-")) }, at: [-180, -110, 0], to: [-150, -90, 0], dist: [760, 640], pan: [-14, -8], tilt: [26, 24], roll: 2, chat: "files" },
  { id: "picker", at: [244, 60, 30], dist: [820, 660], pan: [-12, -7], tilt: [28, 26], roll: 2, extra: "picker" },
  { id: "incoming", aim: { piece: "incoming", pick: (r) => [...r.querySelectorAll<HTMLElement>("[role=alertdialog]")] }, at: [560, 313, 40], dist: [720, 560], pan: [-16, -9], tilt: [30, 28], extra: "incoming" },
  { id: "thread", at: [268, -100, 0], to: [268, -40, 0], dist: [860, 800], pan: [12, 9], tilt: [26, 24], roll: -2, extra: "thread" },
  { id: "controls", at: [28, 370, 0], dist: [540, 480], pan: [10, 8], tilt: [30, 28], roll: 2, view: "call", from: 12.4 },
  { id: "file", aim: { piece: "msgs", pick: (r) => leaves(r, ["owl-city-maps.zip"]) }, at: [-260, 200, 0], dist: [700, 480], pan: [14, 8], tilt: [28, 26], roll: -2, chat: "files" },
  { id: "gif-avatar", at: [604, 20, 0], dist: [480, 400], pan: [-18, -6], tilt: [26, 24], roll: -2 },
  { id: "link-preview", aim: { piece: "msgs", pick: (r) => [...r.querySelectorAll<HTMLElement>(".link-embed-container")] }, at: [-200, 200, 0], dist: [800, 720], pan: [12, 8], tilt: [26, 24], chat: "links" },
  { id: "pins", aim: { piece: "pins", pick: (r) => [r.firstElementChild as HTMLElement] }, at: [300, -230, 30], dist: [560, 520], pan: [-14, -8], tilt: [14, 12], roll: 2, chat: "pins", extra: "pins" },
  { id: "search", at: [514, -150, 4], to: [514, -90, 4], dist: [820, 780], pan: [-12, -8], tilt: [26, 24], extra: "search" },
  { id: "discord-import", aim: { piece: "discord-import", pick: (r) => [r.firstElementChild as HTMLElement] }, at: [604, -220, 30], dist: [640, 580], pan: [16, 10], tilt: [28, 26], roll: -2, extra: "discord-import" },
  { id: "presets", at: [44, 0, 30], dist: [660, 630], pan: [-8, -4], tilt: [14, 12], extra: "presets" },
  { id: "voice-graph", at: [28, -90, 30], to: [28, 60, 30], dist: [840, 770], pan: [-10, -6], tilt: [20, 18], extra: "voice-graph" },
];
for (const id of ["card-sivert", "card-pingy", "card-harbour", "card-night", "card-signal", "card-fingerprint"]) {
  BASE.push({ ...BASE.find((b) => b.id === "card")!, id, card: id, pan: id.length % 2 ? [-34, -16] : [20, 6] });
}
for (const s of BASE) {
  if (s.id.startsWith("call")) Object.assign(s, { view: "call", from: s.id === "call-tile-2" ? 13 : 12 });
  if (s.id === "joins") s.from = 5.2;
  if (s.id === "typing" || s.id === "composer") s.from = 8.9;
  if (s.id === "reactions") s.from = 11.2;
}
/** One shot in every theme, same camera, so the edit can flash between themes while the move carries on. Gryt's own presets only. */
export const THEMES = ["Gryt", "Aurora", "Ember", "Paper", "Lagoon", "Rose", "Ocean", "Sunset", "Citrus", "Forest", "Dusk", "Sorbet", "Blossom", "Eclipse"];
const THEMES_SHOT: Shot = { id: "themes", at: [-120, -40, 0], to: [40, -20, 0], dist: [1250, 1150], pan: [-12, -4], tilt: [24, 22], roll: -2, chat: "memes" };
/** The three-way split: each panel shot in each theme, stacked by the edit, all three in the same theme. */
const themeSlug = (theme: string) => theme.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const SPLIT: Shot[] = EDIT.split.panels.flatMap((id) => EDIT.split.themes.map((theme) => ({ ...BASE.find((b) => b.id === id)!, id: `${id}-${themeSlug(theme)}`, theme, len: EDIT.split.len })));
/** One shot per saved card, all with the same camera on the card, so cutting between them swaps only who it belongs to. */
const OPENED_X = 604 - 100 - 8 - 160;
// One slow orbit and push-in on the card over the whole section: cards-bg is the scene without it, ?layer one card alone.
const CARDS_CAM: Shot = { len: EDIT.cardsLen, id: "cards-bg", at: [OPENED_X, 0, 40], dist: [880, 770], pan: [-30, -14], tilt: [30, 25], roll: -2 };
const CARD_SHOTS: Shot[] = [CARDS_CAM, ...SAVED.map((c) => ({ ...CARDS_CAM, id: `cards-${c.slug}`, card: c.slug }))];
export const SHOTS: Shot[] = [...CARD_SHOTS, ...BASE, ...THEMES.map((theme) => ({ ...THEMES_SHOT, id: `themes-${theme.toLowerCase()}`, theme })), ...SPLIT];
const Q = new URLSearchParams(location.search);
const SHOT = SHOTS.find((s) => s.id === Q.get("shot")) ?? SHOTS[0];
const IS_END = Q.get("shot") === "end";
const LAYER = Q.has("layer");
if (LAYER) document.documentElement.style.background = document.body.style.background = "transparent";

/** Distance from the lens along the view: the same turn about the plate's normal and tilt as the CSS transform. */
/** Distance from the lens along the view, with the CSS transform's own rotations (roll, then pan, then tilt). */
function depthOf(x: number, y: number, z: number, cam: Cam) {
  const r = Math.PI / 180;
  let dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  [dx, dy] = [dx * Math.cos(cam.roll * r) - dy * Math.sin(cam.roll * r), dx * Math.sin(cam.roll * r) + dy * Math.cos(cam.roll * r)];
  dz = -dx * Math.sin(cam.pan * r) + dz * Math.cos(cam.pan * r);
  return cam.dist - (dy * Math.sin(cam.tilt * r) + dz * Math.cos(cam.tilt * r));
}

function camAt(s: Shot, tau: number) {
  const u = clamp(tau / (s.len ?? CLIP_LEN)), e = 0.5 * u + 0.5 * easeOut(u);
  const lerp = ([a, c]: Pair) => a + (c - a) * e;
  const to = s.to ?? s.at;
  const at: V3 = [s.at[0] + (to[0] - s.at[0]) * e, s.at[1] + (to[1] - s.at[1]) * e, s.at[2] + (to[2] - s.at[2]) * e];
  return { cam: { x: at[0], y: at[1], z: at[2], dist: lerp(s.dist), pan: lerp(s.pan), tilt: lerp(s.tilt), roll: s.roll ?? 0 }, focus: at };
}

/** Themes shown in their light version. */
const LIGHT = EDIT.split.light;
function applyTheme(name: string | undefined) {
  const theme = name ? grytPresets.find((p) => p.name === name)?.theme ?? grytTheme : grytTheme;
  const mode = LIGHT.includes(name ?? "") ? "light" : "dark";
  document.documentElement.classList.toggle("dark", mode === "dark");
  document.documentElement.classList.toggle("light", mode === "light");
  const vars = createGrytTheme(grytThemeToOptions(theme, mode)) as Record<string, string>;
  for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
}

/** One shot's clip (?shot=id), or the end card (?shot=end). Its clock starts at 0. */
export function Plate() {
  useFrame();
  const tau = performance.now() / 1000;
  const t = IS_END ? END_AT + tau : (SHOT.from ?? 0) + tau;
  const opened = useOpenedCard();
  const aimed = useAim();
  const { cam, focus: point } = camAt(aimed ? { ...SHOT, at: aimed } : SHOT, tau);
  const shot = { focus: point };
  useEffect(() => applyTheme(SHOT.theme), []);
  useEffect(() => { if (tau >= (IS_END ? 3.2 : SHOT.len ?? CLIP_LEN)) (window as unknown as { __done: boolean }).__done = true; });
  const focus = depthOf(...shot.focus, cam);
  const all = pieces(SHOT.extra === "incoming" ? tau : t, SHOT.view ?? "chat", SHOT.chat, SHOT.card, SHOT.extra, opened ?? undefined).filter((p) => !LAYER || p.id === "opened");
  const cardsCam = SHOT.id.startsWith("cards-");

  return (
    <div id="stage" style={{ position: "relative", width: PW, height: PH, overflow: "hidden", background: LAYER ? "transparent" : "var(--gryt-bg)", perspective: P, perspectiveOrigin: cardsCam ? "50% 50%" : "50% 48%", fontFamily: "var(--gryt-font-sans, inherit)" }}>
      <div style={{ position: "absolute", left: PW / 2, top: PH / 2, transformStyle: "preserve-3d", transform: `translateZ(${P - cam.dist}px) rotateX(${cam.tilt}deg) rotateY(${cam.pan}deg) rotateZ(${cam.roll}deg) translate3d(${-cam.x}px, ${-cam.y}px, ${-cam.z}px)` }}>
        {!LAYER && <div style={{ position: "absolute", width: 1840, height: 1100, transform: "translate3d(-920px, -550px, 0)", borderRadius: 44, background: "var(--gryt-bg)", boxShadow: "0 0 0 1px var(--gryt-neutral-5)" }} />}
        {all.filter((p) => p.shadow !== false).map((p) => (
          <div key={`sh-${p.id}`} style={{ position: "absolute", width: p.w, height: p.h, borderRadius: 20, background: "rgba(0,0,0,.5)", transform: `translate3d(${p.x - p.w / 2 + 6}px, ${p.y - p.h / 2 + 14}px, 1px)`, filter: `blur(${p.z ? 26 : 12}px)` }} />
        ))}
        {all.filter((p) => (p.show ?? 1) > 0.001 || p.id === SHOT.aim?.piece).map((p) => {
          // Measured at the piece's point nearest the focus, so a big panel the focus sits on stays sharp there.
          const nx = clamp(shot.focus[0], p.x - p.w / 2, p.x + p.w / 2), ny = clamp(shot.focus[1], p.y - p.h / 2, p.y + p.h / 2);
          const blur = Math.min(14, Math.abs(depthOf(nx, ny, p.z ?? 0, cam) - focus) * 0.014);
          return (
            <div key={p.id} data-piece={p.id} data-box={`${p.x},${p.y},${p.z ?? 2},${p.w},${p.h}`} style={{ position: "absolute", width: p.w, height: p.h, boxSizing: "border-box", transform: `translate3d(${p.x - p.w / 2}px, ${p.y - p.h / 2}px, ${p.z ?? 2}px)`, opacity: p.show ?? 1, filter: blur > 0.3 ? `blur(${blur.toFixed(2)}px)` : undefined, overflow: "hidden", ...p.style }}>
              {p.node}
            </div>
          );
        })}
      </div>
      {!LAYER && <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: `radial-gradient(1000px 800px at ${520 + Math.sin(t * 0.35) * 260}px ${820 + Math.cos(t * 0.27) * 200}px, rgba(255,255,255,.08), transparent 70%)` }} />}
      {!LAYER && <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "radial-gradient(ellipse at 50% 45%, transparent 60%, rgba(0,0,0,.32) 100%)" }} />}
      {IS_END && <EndCard t={t} />}
    </div>
  );
}

/** The new owl comes into focus on the last cut, then the name and the line, an eighth apart. */
function EndCard({ t }: { t: number }) {
  const at = (d: number, dur = 0.9) => (t < END_AT + d ? 0 : easeOut(clamp((t - END_AT - d) / dur)));
  const owl = at(0), name = at(BEAT / 2), line = at(BEAT), url = at(BEAT * 1.5);
  if (t < END_AT) return null;
  return (
    <div style={{ position: "absolute", inset: 0, background: "var(--gryt-bg)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 28 }}>
      <img src="/logo.svg" alt="" style={{ width: 300, height: 300, transform: `scale(${0.9 + 0.1 * owl})`, opacity: clamp(owl * 1.6), filter: owl < 0.99 ? `blur(${(1 - owl) * 14}px)` : undefined }} />
      <div style={{ fontSize: 120, fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 1, color: "var(--gryt-neutral-12)", opacity: name, transform: `translateY(${(1 - name) * 30}px)` }}>Gryt</div>
      <div style={{ fontSize: 44, fontWeight: 600, color: "var(--gryt-neutral-11)", opacity: line, transform: `translateY(${(1 - line) * 20}px)`, textAlign: "center", lineHeight: 1.25 }}>Open-source voice, text<br />and video chat</div>
      <div style={{ fontSize: 30, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--gryt-neutral-10)", opacity: url }}>est. 2021</div>
      <div style={{ position: "absolute", bottom: 150, fontSize: 34, fontFamily: "var(--font-mono, monospace)", color: "var(--gryt-accent-11)", opacity: url }}>gryt.chat</div>
    </div>
  );
}

function Head({ name, icon }: { name: string; icon: "chat" | "voice" | "forum" }) {
  const Icon = icon === "voice" ? PiSpeakerHighFill : icon === "forum" ? PiChatsTeardropFill : PiChatTeardropTextFill;
  return (
    <div className="flex min-w-0 items-center gap-2" style={{ padding: "0 0 12px" }}>
      <Icon size={18} style={{ color: "var(--gryt-neutral-11)" }} />
      <span className="min-w-0 truncate text-lg font-bold" style={{ color: "var(--gryt-neutral-12)" }}>{name}</span>
    </div>
  );
}

function Rail() {
  return (
    <div className="flex flex-col h-full gap-4 items-center justify-between" data-gryt="sidebar">
      <div className="flex flex-col gap-4 items-center" style={{ paddingTop: 8 }}>
        <IconButton aria-label="Direct messages" tone="ghost"><PiChatsTeardropFill size={20} /></IconButton>
        <div style={{ width: 26, height: 1, background: "var(--gryt-neutral-6)" }} />
        {["Owl City", "Lan Party", "Book Club"].map((name) => (
          <Avatar key={name} size="small" className="rounded-(--gryt-radius-md) p-0" fallback={<GeneratedServerIcon seed={name} />} />
        ))}
        <IconButton tone="neutral" size="xsmall" aria-label="Add new server"><PiPlus size={16} /></IconButton>
      </div>
      <Avatar size="small" fallback="G" src="/logo.svg" style={{ marginBottom: 8 }} />
    </div>
  );
}

const barState = (on: boolean) => controlState(false, on);
/** The call's control bar as Controls draws it, with its state set by the film rather than by a connection. */
function VoiceBar({ muted, sharing }: { muted: boolean; sharing: boolean }) {
  const icon = { size: 20 };
  return (
    <div className="flex h-full items-center justify-center gap-1.5">
      <SplitControl state={barState(muted)} arrowOpen={false} arrow={<SplitArrow state={barState(muted)} open={false} aria-label="Microphone options" />}>
        <CallControlButton size="large" style={BAR_BUTTON_STYLE} state={barState(muted)} idleClassName={SPLIT_BUTTON_CLASS} aria-label="Mute microphone">{muted ? <PiMicrophoneSlashFill {...icon} /> : <PiMicrophoneFill {...icon} />}</CallControlButton>
      </SplitControl>
      <SplitControl state={barState(false)} arrowOpen={false} arrow={<SplitArrow state={barState(false)} open={false} aria-label="Headset options" />}>
        <CallControlButton size="large" style={BAR_BUTTON_STYLE} state={barState(false)} idleClassName={SPLIT_BUTTON_CLASS} aria-label="Deafen"><PiSpeakerHighFill {...icon} /></CallControlButton>
      </SplitControl>
      <SplitControl state="live" arrowOpen={false} arrow={<SplitArrow state="live" open={false} aria-label="Camera options" />}>
        <CallControlButton size="large" style={BAR_BUTTON_STYLE} state="live" idleClassName={SPLIT_BUTTON_CLASS} aria-label="Turn camera off"><PiCameraFill {...icon} /></CallControlButton>
      </SplitControl>
      <CallControlButton size="large" style={BAR_BUTTON_STYLE} state={sharing ? "live" : "idle"} className={sharing ? undefined : BAR_SOLO_CLASS} aria-label="Share your screen"><PiMonitorArrowUpFill {...icon} /></CallControlButton>
      <CallControlButton size="large" style={BAR_BUTTON_STYLE} state="idle" className={LEAVE_CLASS} aria-label="Leave voice channel"><PiSignOutFill {...icon} /></CallControlButton>
    </div>
  );
}

const REPLIES: Line[] = [
  { id: "r1", who: nm("Justin"), text: "who's bringing the extra headset?", min: 6 },
  { id: "r2", who: nm("Anise"), text: "me, and the long cable", min: 7 },
  { id: "r3", who: nm("Leo"), text: "I'll set up the second screen for the share", min: 8, reactions: [{ src: ":Approve:", amount: 3, users: ["a", "b", "c"] }] },
];
const asMessage = (l: Line) => ({ conversation_id: "general", message_id: l.id, sender_server_id: `u-${l.who}`, sender_nickname: l.who, text: l.text, created_at: new Date(Date.UTC(2026, 10, 6, 20, l.min)).toISOString(), attachments: null, reactions: null }) as never;
/** A thread on Carlo's message, open beside the chat the way the client opens it. */
function Thread() {
  return (
    <ThreadPanel
      thread={{ thread_id: "t-lobby", conversation_id: "general", root_message_id: "p5", title: "Saturday LAN", status: "open", reply_count: REPLIES.length, last_message_at: new Date().toISOString() } as never}
      root={asMessage(NEW_LINE)} messages={REPLIES.map(asMessage)} loading={false} beside onClose={() => {}}
      renderMessage={(m) => <Messages serverHost={location.host} lines={[[NEW_LINE, ...REPLIES].find((l) => l.id === (m as { message_id: string }).message_id)!]} />}
      renderComposer={() => <ChatEditor placeholder="Reply in thread" onSend={() => {}} serverHost={location.host} />}
    />
  );
}

/** For a cards- shot: that member's card, open beside the member list at its middle. */
function useOpenedCard() {
  const saved = SHOT.id.startsWith("cards-") ? SAVED_MEMBERS[SAVED.findIndex((c) => `cards-${c.slug}` === SHOT.id)] : undefined;
  return saved ? { member: saved, y: 0 } : null;
}

/** The smallest elements whose own text is one of these, or holds it. */
function leaves(root: HTMLElement, texts: string[]): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("*")].filter((el) => texts.some((t) => el.textContent?.trim() === t) && ![...el.children].some((c) => texts.some((t) => c.textContent?.trim() === t)));
}

/** Where the shot's aim sits on the plate, measured once its piece has laid out. `key` re-measures when the piece moves. */
function useAim(key?: number): [number, number, number] | null {
  const [at, setAt] = useState<[number, number, number] | null>(null);
  const [measured, setMeasured] = useState<number | undefined | null>(null);
  useLayoutEffect(() => {
    // Measured again for the first half second: attachments and pictures move things as they load.
    if (!SHOT.aim || (measured === (key ?? -1) && performance.now() > 500)) return;
    const piece = document.querySelector<HTMLElement>(`[data-piece="${SHOT.aim.piece}"]`);
    const els = piece ? SHOT.aim.pick(piece).filter(Boolean) : [];
    if (!piece || els.length === 0) return;
    const [x, y, z, w, h] = piece.dataset.box!.split(",").map(Number);
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const el of els) {
      let ox = 0, oy = 0;
      for (let n: HTMLElement | null = el; n && n !== piece; n = n.offsetParent as HTMLElement | null) { ox += n.offsetLeft; oy += n.offsetTop; }
      l = Math.min(l, ox); t = Math.min(t, oy); r = Math.max(r, ox + el.offsetWidth); b = Math.max(b, oy + el.offsetHeight);
    }
    const next: [number, number, number] = [x - w / 2 + (l + r) / 2, y - h / 2 + (t + b) / 2, z];
    // Only on a real change, or the effect sets state on every render and React stops.
    if (!at || Math.abs(at[0] - next[0]) > 0.5 || Math.abs(at[1] - next[1]) > 0.5 || at[2] !== next[2]) setAt(next);
    if (measured !== (key ?? -1)) setMeasured(key ?? -1);
  });
  return at;
}
