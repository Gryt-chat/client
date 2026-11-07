import { Avatar, Button, IconButton, Tabs, TextField } from "@gryt/ui";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { GeneratedServerIcon } from "@/common";

import type { Channel, SidebarItem } from "@/settings/src/types/server";
import type { Clients } from "@/socket/src/types/clients";

import { PiChatsTeardropFill, PiChatTeardropTextFill, PiGearFill, PiLinkFill, PiPlus, PiShieldCheckFill, PiUsersThreeFill } from "../lib/icons";
import { AddNewServer } from "../packages/settings/src/components/addServer";
import { ServerHeader } from "../packages/socket/src/components/ServerHeader";
import { ChannelList } from "../packages/socket/src/components/ChannelList";
import { ChatEditor } from "../packages/socket/src/components/ChatEditor";
import { getCustomEmojis, setCustomEmojis } from "../packages/socket/src/utils/emojiData";
import { CreateChannelDialog, type NewChannelOptions } from "../packages/socket/src/components/CreateChannelDialog";
import { click, Cursor, leave, moveTo, touch } from "./cursor";
import { AUTOMATED, Forum, type Line, Messages, PEOPLE } from "./examples";
import { Card, FRIENDS, ME, Members, Typing } from "./people";
import { FolderPermissions, RoleEditor } from "./roles";
import { aimAt, Guide, lookAt, meditate, watchActivity, owlPosition, place, placeOn, pointAt, relax, setStiffness, stagePoint, point, quiet, say, setMood, wave } from "./guide";
import { LiveCard, LiveMembers } from "./liveOwl";
import { dressUp, Wardrobe } from "./wardrobe";
import { VoiceGrid } from "./voice";
import { createGrytTheme, grytPresetsById, grytThemeToOptions } from "@gryt/ui";
import { DirectMessagePrivacyNotice } from "../packages/socket/src/components/DirectMessagePrivacyNotice";

const DM: Line[] = [
  { id: "dm-1", who: "Carlo", text: "you coming to game night?", min: 30 },
  { id: "dm-2", who: "Gryt", text: "wouldn't miss it :kitty_dance:", min: 31 },
];

/** Puts a shipped theme on the page the way the client does, through createGrytTheme. */
function wearTheme(id: string | null) {
  const root = document.documentElement;
  const preset = id ? grytPresetsById.get(id) : null;
  for (const name of Array.from(root.style)) if (name.startsWith("--gryt-")) root.style.removeProperty(name);
  if (!preset) return;
  const vars = createGrytTheme(grytThemeToOptions(preset.theme, "dark")) as Record<string, string>;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}
import { avatarSeed, owlAvatarDataUri } from "@gryt/owl";

/** Marks a storyboard beat: its time and where the owl is, for the boards Sivert positions the owl on. */
// Owl spots per beat from Sivert's storyboard (owl centre, and the bubble's offset from the owl's top-left).
const SPOTS: Record<string, [number, number, { dx: number; dy: number }?]> = {
  "01-hello": [734, 540, { dx: 0, dy: -70 }],
  "02-add-server": [377, 454],
  "03-channels": [492, 675, { dx: 148, dy: 10 }],
  "04-folders": [481, 662],
  "05-chat": [203, 515],
  "06-roles": [156, 540, { dx: 0, dy: -70 }],
  "07-invite": [698, 275, { dx: 17, dy: -50 }],
  "08-friends": [1274, 346],
  "09-reply": [1236, 684],
  "10-lounge": [301, 595, { dx: -145, dy: -75 }],
};

/** Left of the rail, level with the channel list, so new channels never land under the owl. */
function besideRail() {
  const rail = flat(() => $("#s-rail")!.getBoundingClientRect());
  const list = stagePoint($("#s-channels")!);
  const left = stagePoint($("#s-rail")!).x - (rail.width / 2) * (W / flat(() => $("#stage")!.getBoundingClientRect()).width);
  place(left - 95, list.y, { dx: 0, dy: -70 });
}

function beat(id: string) {
  const at = SPOTS[id];
  if (id === "03-channels" || id === "04-folders" || id === "10-lounge") besideRail();
  else if (at) place(at[0], at[1], at[2]);
  const o = owlPosition();
  console.error(`motion: beat ${id} t=${(performance.now() / 1000).toFixed(2)} owl=${o.x},${o.y}`);
}
import "./animatedImages";
import { sfx } from "./sfx";
import { $, byText, ease, flat, until, get, H, hold, set, to, useFrame, W, wait } from "./stage";
import { key, type, typeInput } from "./typing";

const PERSPECTIVE = 1600;

function World({ children }: { children: ReactNode }) {
  useFrame();
  // A 2D camera: perspective made getBoundingClientRect disagree with what Chrome painted, and the cursor aims by it.
  const sc = PERSPECTIVE / (PERSPECTIVE - get("c.z"));
  const t = `scale(${sc}) translate(${-get("c.x")}px, ${-get("c.y")}px)`;
  // The tilt goes on body, one flat layer with dialogs, cursor and owl on it, so nothing inside it disagrees.
  document.documentElement.style.perspective = "1700px";
  document.documentElement.style.background = "#0b0c10";
  document.body.style.background = "radial-gradient(circle, rgba(180,175,255,.15) 1.6px, transparent 2.2px) 0 0 / 34px 34px, var(--gryt-bg)";
  document.body.style.minHeight = "100vh";
  document.body.style.transformOrigin = "50% 50%";
  document.body.style.transform = `rotateX(${get("c.rx")}deg) rotateY(${get("c.ry")}deg) scale(1.12)`;
  return <div style={{ position: "absolute", left: W / 2, top: H / 2, transform: t, transformOrigin: "0 0" }}>{children}</div>;
}

function Panel({ k, x, y, z = 0, ry = 0, rx = 0, zoom = 1, style, children }: {
  k: string; x: number; y: number; z?: number; ry?: number; rx?: number; zoom?: number; style?: CSSProperties; children?: ReactNode;
}) {
  useFrame();
  const o = get(`${k}.o`, 0);
  const s = get(`${k}.s`, 0.94);
  const lift = get(`${k}.y`, 36);
  const dx = get(`${k}.x`, 0);
  const blur = get(`${k}.blur`, 0);
  return (
    <div
      style={{
        position: "absolute", left: x + dx, top: y + lift, transform: `translate(-50%, -50%) translateZ(${z}px) rotateY(${ry}deg) rotateX(${rx}deg) scale(${s})`,
        opacity: o, visibility: o <= 0.001 ? "hidden" : "visible", filter: blur > 0.05 ? `blur(${blur}px)` : undefined,
      }}
    >
      {/* A scale, not CSS zoom: zoom inside a 3D transform throws off getBoundingClientRect, and the cursor aims by it. */}
      <div style={{ transform: `scale(${zoom})`, position: "relative", ...style }}>{children}</div>
    </div>
  );
}


/** Moves the camera. Anything quick enough to read as a cut gets a whoosh. */
function camera(target: Record<string, number>, dur: number, e = ease.inOut) {
  if (dur <= 700) sfx("whoosh", { dur });
  for (const [k, v] of Object.entries(target)) to(`c.${k}`, v, dur, e);
}
function cut(target: Record<string, number>) {
  for (const [k, v] of Object.entries(target)) set(`c.${k}`, v);
}

type Target = string | { getBoundingClientRect(): DOMRect };

/**
 * Points the camera at whatever `targets` cover and sizes them to `fill` of the frame,
 * measured on screen, so a shot never depends on hand-tuned numbers.
 */
async function frame(targets: Target[], o: { fill?: number; dur?: number; cut?: boolean; dy?: number; dx?: number; at?: { x: number; y: number }; rx?: number; ry?: number } = {}) {
  const { fill = 0.84, dur = 650, dy = 0, dx = 0 } = o;
  const stage = flat(() => document.getElementById("stage")!.getBoundingClientRect());
  const sc = stage.width / W;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const target of targets) {
    const el = typeof target === "string" ? document.querySelector(target) : target;
    if (!el) continue;
    const rect = flat(() => el.getBoundingClientRect());
    if (!rect.width) continue;
    l = Math.min(l, (rect.left - stage.left) / sc); r = Math.max(r, (rect.right - stage.left) / sc);
    t = Math.min(t, (rect.top - stage.top) / sc); b = Math.max(b, (rect.bottom - stage.top) / sc);
  }
  if (!Number.isFinite(l)) return;
  const s = PERSPECTIVE / (PERSPECTIVE - get("c.z"));
  const x = get("c.x") + ((l + r) / 2 - W / 2) / s + dx;
  const y = get("c.y") + ((t + b) / 2 - H / 2) / s + dy;
  const want = s * Math.min((W * fill) / (r - l), (H * fill) / (b - t));
  const z = PERSPECTIVE - PERSPECTIVE / want;
  // `at` puts the targets' centre at that fraction of the frame instead of the middle.
  const ax = o.at ? (o.at.x - 0.5) * W / want : 0;
  const ay = o.at ? (o.at.y - 0.5) * H / want : 0;
  const tilt = { rx: o.rx ?? get("c.rx"), ry: o.ry ?? get("c.ry") };
  if (o.cut) cut({ x: x - ax, y: y - ay, z, ...tilt });
  else camera({ x: x - ax, y: y - ay, z, ...tilt }, dur);
  if (!o.cut) await wait(dur);
}

/** Keeps the app's dialogs 28px right of the channel list (or of the rail, before the list is there), every frame. */
function DialogPlacer() {
  useFrame();
  const rail = flat(() => document.getElementById("s-rail")?.getBoundingClientRect());
  const list = flat(() => document.getElementById("s-channels")?.getBoundingClientRect());
  if (rail && list) {
    const right = get("slot.s-channels", 0) > 0.5 ? list.right : rail.right;
    document.documentElement.style.setProperty("--motion-dialog-x", `${right + 28}px`);
  }
  return null;
}

/** Pans so the rail, the list (once it is there) and the open dialog sit centred as one group. */
async function centerGroup(dur = 900) {
  const stage = flat(() => document.getElementById("stage")!.getBoundingClientRect());
  const k = stage.width / W;
  const rail = flat(() => document.getElementById("s-rail")!.getBoundingClientRect());
  const list = flat(() => document.getElementById("s-channels")!.getBoundingClientRect());
  const dlg = document.querySelector(".gryt-dialog");
  const dw = dlg ? flat(() => dlg.getBoundingClientRect()).width : 0;
  const right = (get("slot.s-channels", 0) > 0.5 ? list.right : rail.right) + 28 + dw;
  const mid = ((rail.left + right) / 2 - stage.left) / k;
  const s = PERSPECTIVE / (PERSPECTIVE - get("c.z"));
  camera({ x: get("c.x") + (mid - W / 2) / s }, dur);
  await wait(dur);
}

function RailExtra({ children }: { children: ReactNode }) {
  useFrame();
  return <div style={{ opacity: get("rail.extra", 1) }}>{children}</div>;
}

function Plus({ children }: { children: ReactNode }) {
  useFrame();
  const o = get("plus.o", 1);
  return <div style={{ opacity: o, transform: `scale(${0.5 + 0.5 * o})` }}>{children}</div>;
}

/** The server rail, with the same markup and pieces as components/sidebar.tsx. */
function Rail({ servers }: { servers: string[] }) {
  return (
    <div className="flex flex-col h-full gap-4 items-center justify-between" data-gryt="sidebar">
      <div className="flex flex-col gap-4 pt-2 items-center">
        <RailExtra><IconButton aria-label="Direct messages" tone="ghost"><PiChatsTeardropFill size={20} /></IconButton></RailExtra>
        <RailExtra><div style={{ width: 26, height: 1, background: "var(--gryt-neutral-6)" }} /></RailExtra>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {servers.map((name) => (
            <div key={name} style={{ animation: "motion-pop .5s cubic-bezier(.16,1,.3,1)" }}>
              <Avatar size="small" className="rounded-(--gryt-radius-md) p-0" fallback={<GeneratedServerIcon seed={name} />} />
            </div>
          ))}
        </div>
        <Plus><IconButton tone="neutral" size="xsmall" aria-label="Add new server" id="addserver"><PiPlus size={16} /></IconButton></Plus>
      </div>
    </div>
  );
}



// Real emoji from the community server, so the autocomplete shows an animated one.
// The page itself as the server: message images only load from their own server's host.
const EMOJI_HOST = location.host;
export const EMOJIS = ["catJAM", "KEKW", "vibecat", "kitty_blush", "kitty_dance", "gryt", "InLove", "Approve", "Peace", "upvote", "goofy_ah_cat", "cat_sus"];
setCustomEmojis([{ name: "wiggle", file_id: "" }, ...EMOJIS.map((name) => ({ name, file_id: "" }))], EMOJI_HOST);
// The community server sends no CORS header, so the render reads local copies (render-motion.mjs fetches them).
for (const e of getCustomEmojis(EMOJI_HOST)) e.url = location.origin + (e.name === "wiggle" ? "/motion-assets/wiggle.webp" : `/motion-assets/emoji/${e.name}.webp`);

const ch = (id: string, name: string, extra: Partial<Channel> = {}): Channel => ({ id, name, type: "text", layout: "chat", ...extra });


/** Cursor and owl, portalled over the app's own dialogs and scaled like the stage. */
function Overhead({ children }: { children: ReactNode }) {
  useFrame();
  const stage = flat(() => document.getElementById("stage")?.getBoundingClientRect());
  const s = stage ? stage.width / W : 1;
  return createPortal(
    <div id="overhead" style={{ position: "fixed", left: stage?.left ?? 0, top: stage?.top ?? 0, width: W, height: H, transform: `scale(${s})`, transformOrigin: "0 0", zIndex: 1000, pointerEvents: "none", overflow: "hidden" }}>{children}</div>,
    document.body,
  );
}

const SURFACE: CSSProperties = { borderRadius: 20, background: "var(--gryt-neutral-2)", overflow: "hidden" };

/** One slot of the client layout. It holds its place from the start and only shows up when its act reveals it. */
function Slot({ id, width, from = "up", children, style }: { id: string; width?: number; from?: "left" | "right" | "up"; children?: ReactNode; style?: CSSProperties }) {
  useFrame();
  const p = get(`slot.${id}`, 0);
  const off = (1 - p) * 70;
  const move = from === "left" ? `translateX(${-off}px)` : from === "right" ? `translateX(${off}px)` : `translateY(${off}px)`;
  return (
    <div id={id} style={{ width, flex: width ? "none" : 1, minWidth: 0, opacity: Math.min(1, p * 1.6), transform: `${move} scale(${0.96 + 0.04 * p})`, visibility: p <= 0.001 ? "hidden" : "visible", ...SURFACE, ...style }}>
      {children}
    </div>
  );
}
function reveal(id: string, dur = 800) {
  sfx("pop");
  to(`slot.${id}`, 1, dur, ease.expo);
}

/** Something shown over the layout, the way the app opens settings: the client dims behind it. */
function Overlay({ id, children, width }: { id: string; children?: ReactNode; width: number }) {
  useFrame();
  const p = get(`ov.${id}`, 0);
  return (
    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none", visibility: p <= 0.001 ? "hidden" : "visible" }}>
      <div id={id} style={{ width, opacity: p, transform: `translateY(${(1 - p) * 30}px) scale(${0.96 + 0.04 * p})`, padding: 24, ...SURFACE, borderRadius: "var(--gryt-radius-lg)", pointerEvents: "auto" }}>{children}</div>
    </div>
  );
}
function Dim() {
  useFrame();
  const p = get("dim", 0);
  return <div style={{ position: "absolute", inset: -20, borderRadius: 28, background: "rgba(8,9,12,.62)", opacity: p, pointerEvents: "none" }} />;
}

type ChatView = "empty" | "chat" | "forum" | "bot" | "live" | "voice" | "dm";

export function Film() {
  const [channels, setChannels] = useState<Channel[]>([ch("general", "general")]);
  const [items, setItems] = useState<SidebarItem[]>([{ id: "i-general", kind: "channel", channelId: "general", position: 10 }]);
  const [selected, setSelected] = useState<string | null>("general");
  const [createOpen, setCreateOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [servers, setServers] = useState<string[]>([]);
  const [members, setMembers] = useState([ME]);
  const [feed, setFeed] = useState<Line[]>([]);
  const react = (src: string, msg: { message_id: string }, who = "u-me") => setFeed((l) => l.map((x) => {
    if (x.id !== msg.message_id) return x;
    const rs = [...(x.reactions ?? [])];
    const at = rs.findIndex((r) => r.src === src);
    if (at < 0) rs.push({ src, amount: 1, users: [who] });
    else if (!rs[at].users.includes(who)) rs[at] = { ...rs[at], amount: rs[at].amount + 1, users: [...rs[at].users, who] };
    return { ...x, reactions: rs };
  }));
  const [typing, setTyping] = useState<typeof FRIENDS>([]);
  const [shownCard, setCard] = useState<(typeof FRIENDS)[number] | null>(null);
  const [view, setView] = useState<ChatView>("empty");
  const [clients, setClients] = useState<Clients>({});
  const [copied, setCopied] = useState(false);
  const [settingsTab, setSettingsTab] = useState("overview");
  useEffect(() => {
    const made = (e: Event) => { setServers((s) => [...s, (e as CustomEvent<string>).detail]); sfx("pop"); };
    window.addEventListener("motion:server-created", made);
    return () => window.removeEventListener("motion:server-created", made);
  }, []);
  // Dialogs stay where the app portals them, over the screen, so they report the same place they paint.
  const dialogHost = { current: document.body };


  const createChannel = (o: NewChannelOptions) => {
    const id = o.name;
    setChannels((cs) => [...cs, ch(id, o.name, { type: o.type, layout: o.layout, automated: o.automated })]);
    setItems((is) => [...is, { id: `i-${id}`, kind: "channel", channelId: id, position: ({ lounge: 20, clips: 12 } as Record<string, number>)[id] ?? 50 }]);
    setSelected(id);
    sfx("pop");
  };

  useEffect(() => {
    (async () => {
      await document.fonts.ready;
      watchActivity();
      set("layout.o", 1); set("layout.s", 1); set("layout.y", 0);
      const DIALOG = '[role="dialog"]';
      if (new URLSearchParams(location.search).get("cut") === "hero") {
        // The front-page cut: the same pieces, no dialogs, almost no talking, about half a minute.
        await wait(60);
        set("rail.extra", 0); set("slot.s-rail", 1);
        await wait(40);
        await frame(["#addserver"], { fill: 0.16, cut: true, rx: 0, ry: 0 });
        set("plus.o", 0);
        await wait(80);
        placeOn($("#addserver")!);
        set("guide.o", 1); set("owl.scale", 0); set("owl.rise", -1); set("owl.paws", 0);
        to("owl.scale", 1, 600, ease.spring);
        sfx("pop");
        await hold(500);
        to("owl.rise", 0, 420, ease.spring); to("owl.paws", 1, 420, ease.out);
        await hold(300);
        const hi = wave(1800);
        await say("Hey! I'm Gryt!", undefined, undefined, "happy");
        await hi;
        setMood("open");
        set("guide.o", 0.15);
        await say2("Made by one person since 2021.", 2000);
        await say2("Built from the ground up. Even the voice server.", 2400);
        set("guide.o", 1);
        beat("01-hello");
        await wait(250);
        to("plus.o", 1, 500, ease.spring);
        await hold(500);
        cue("Host it on your own computer");
        await click(await until(() => $("#addserver")), 500);
        window.dispatchEvent(new CustomEvent("motion:server-created", { detail: "Owl City" }));
        to("rail.extra", 1, 700, ease.out);
        reveal("s-channels", 700);
        await frame(["#s-rail [aria-label='Direct messages']", "#addserver", "#channels button"], { fill: 0.17, dur: 900, at: { x: 0.34, y: 0.3 }, rx: 6, ry: 9 });
        besideRail();
        cue("Channels and folders");
        meditate(true);
        await hold(500);
        const burst: [string, string, Partial<Channel>, number][] = [
          ["clips", "clips", {}, 12], ["memes", "memes", {}, 13], ["lounge", "lounge", { type: "voice" }, 20], ["late-night", "fireflies", { type: "voice" }, 22],
          ["art", "art", {}, 30], ["music", "music", {}, 31], ["photos", "photos", {}, 32], ["lfg", "lfg", {}, 40], ["deep-rock", "deep-rock", {}, 41], ["game-night", "game night", { type: "voice" }, 43],
        ];
        for (const [id, name, fields, position] of burst) {
          setChannels((cs) => [...cs, ch(id, name, fields)]);
          setItems((is) => [...is, { id: `i-${id}`, kind: "channel", channelId: id, position }]);
          sfx("pop");
          await wait(40);
        }
        await hold(400);
        const groups: [string, string, number, string[]][] = [
          ["f-hang", "Hangout", 5, ["general", "clips", "memes", "lounge", "late-night"]], ["f-make", "Creative", 25, ["art", "music", "photos"]], ["f-games", "Games", 35, ["lfg", "deep-rock", "game-night"]],
        ];
        const inFolder = Object.fromEntries(groups.flatMap(([fid, , , cs]) => cs.map((c) => [`i-${c}`, fid])));
        setItems((is) => [...is.map((i) => (inFolder[i.id] ? { ...i, parentItemId: inFolder[i.id] } : i)), ...groups.map(([id, label, position]) => ({ id, kind: "folder" as const, label, position }))]);
        sfx("pop");
        await hold(700);
        meditate(false);
        void frame(["#layout"], { fill: 0.8, dur: 900, rx: 5, ry: -7 });
        reveal("s-chat", 700);
        setView("live");
        await hold(400);
        reveal("s-members", 700);
        await hold(400);
        beat("08-friends");
        cue("Invite your friends");
        void wave(1500);
        for (const [i, f] of FRIENDS.entries()) {
          setMembers((m) => [...m, f]);
          setFeed((l) => [...l, { id: `j-${i}`, who: f.nickname, text: `${f.nickname} joined the server.`, min: 1 + i, system: true }]);
          sfx("pop");
          await hold(100);
        }
        cue("Custom emoji and reactions");
        for (const [n, [who, text]] of Object.values(HELLOS).entries()) {
          setFeed((l) => [...l, text === "hello-cat"
            ? { id: `h-${n}`, who, text: null, min: 20 + n, attachments: ["hello-cat.png"], enriched_attachments: [{ file_id: "hello-cat.png", mime: "image/png", size: 95_000, original_name: "hello.png", width: 368, height: 324, has_thumbnail: false, local_url: `${location.origin}/motion-assets/people/hello-cat.png` }] }
            : { id: `h-${n}`, who, text, min: 20 + n }]);
          sfx("pop");
          await hold(230);
          if (n === 1) react(":catJAM:", { message_id: "h-0" }, "u-pingy");
          if (n === 4) react(":KEKW:", { message_id: "h-2" }, "u-carlo");
        }
        for (const [i, f] of FRIENDS.slice(0, 5).entries()) {
          setClients((c) => ({ ...c, [`c-${i}`]: { serverUserId: f.serverUserId, nickname: f.nickname, isMuted: false, isDeafened: false, color: "#968ff8", streamID: `s-${i}`, hasJoinedChannel: true, voiceChannelId: "lounge", isConnectedToVoice: true, isAFK: false } }));
          await hold(120);
        }
        await hold(500);
        const home = get("c.x");
        await dressUp(
          async () => { cue(""); sfx("whoosh", { dur: 1200 }); camera({ x: home }, 1200); beat("10-lounge"); await hold(1300); },
          () => { cue("Dress up your owl"); sfx("whoosh", { dur: 1200 }); camera({ x: home + 2600 }, 1200); place(960, 540, { dx: 0, dy: -80 }); },
          true,
        );
        await click(await until(() => byText("lounge", $("#s-channels"))), 500);
        setView("voice");
        cue("Voice and video");
        sfx("pop");
        await hold(2200);
        cue("");
        await say2("Its own voice connection, without WebRTC. In beta.", 2600);
        await say2("Direct messages the server can't read.", 2200);
        setView("dm");
        cue("Encrypted with MLS");
        sfx("pop");
        await hold(1800);
        setView("live");
        cue("47 themes");
        for (const id of ["ember", "paper", "owl-forest", "dracula", "ocean", "sunset"]) { wearTheme(id); sfx("click"); await hold(330); }
        wearTheme("gryt");
        cue("");
        await say2("Nothing security-related ships until a person has read every line.", 3000);
        // The end: everything dims, Gryt comes to the middle in his ring, and the name settles under him.
        cue("");
        to("dim", 1, 900, ease.inOut);
        setStiffness(18);
        place(960, 470, { dx: 0, dy: -80 });
        to("owl.scale", 2.2, 1000, ease.inOut);
        await hold(1300);
        setStiffness(5);
        setMood("happy");
        to("end.o", 1, 800, ease.out);
        await hold(3000);
        (window as unknown as { __done: boolean }).__done = true;
        return;
      }

      // Act 1: the rail on its own, and a server made from its +.
      await wait(60);
      set("cur.x", 1180); set("cur.y", 760);
      // Only the +, alone in the middle of the frame.
      set("rail.extra", 0);
      // Measured where the rail ends up, not where its entrance starts.
      set("slot.s-rail", 1);
      await wait(40);
      await frame(["#addserver"], { fill: 0.16, cut: true, rx: 0, ry: 0 });
      // Gryt spawns where the + is; the + appears behind him as he moves aside.
      set("plus.o", 0);
      await wait(80);
      placeOn($("#addserver")!);
      set("guide.o", 1); set("owl.scale", 0); set("owl.rise", -1); set("owl.paws", 0);
      to("owl.scale", 1, 700, ease.spring);
      sfx("pop");
      await hold(700);
      to("owl.rise", -0.55, 600, ease.out);
      await hold(800);
      to("owl.rise", 0, 420, ease.spring);
      to("owl.paws", 1, 420, ease.out);
      await hold(300);
      // Hello first, from where the + will be: a wave and a smile.
      const hi = wave(2800);
      await say("Hey! I'm Gryt! Let's make a server together.", undefined, undefined, "happy");
      await hi;
      setMood("open");
      beat("01-hello");
      await wait(350);
      to("plus.o", 1, 600, ease.spring);
      await hold(1000);
      await click(await until(() => $("#addserver")), 700);
      setAddOpen(true);
      beat("02-add-server");
      // Out to true scale: the rail, and the dialog opening beside it.
      to("rail.extra", 1, 900, ease.out);
      await frame(["#s-rail [aria-label='Direct messages']", "#addserver", "#channels button"], { fill: 0.17, dur: 1100, at: { x: 0.34, y: 0.3 }, rx: 6, ry: 9 });
      await until(() => $(DIALOG));
      await centerGroup(700);
      aimAt("#s-rail");
      await until(() => $(DIALOG));
      await hold(700);
      await click(await until(() => byText("Create my own", dialogHost.current).closest("button")!), 560);
      const nameField = (await until(() => $('input[placeholder="My Server"]', dialogHost.current))) as HTMLInputElement;
      await hold(500);
      await say("I'll host it right here in my client.");
      await click(nameField, 450);
      await typeInput(nameField, "Owl City", 125);
      await hold(900);
      await click(await until(() => byText("Create", dialogHost.current, "button")), 500);
      await wait(150);
      setAddOpen(false);
      // The dialog hands focus back to + when it closes; the ring would sit there for the rest of the film.
      setTimeout(() => (document.activeElement as HTMLElement | null)?.blur(), 400);

      // The channel list attaches beside the rail: the sidebar.
      await wait(150);
      reveal("s-channels", 800);
      await hold(900);
      await say("Owl City is live!", undefined, undefined, "happy");
      setMood("open");
      await hold(400);

      // Act 2: channels, three by hand and the rest after, then folders.
      beat("03-channels");
      await say("Now some channels.", "eyes-starry", "#s-rail");
      setCreateOpen(true);
      await until(() => $(DIALOG));
      await wait(250);
      await centerGroup(800);
      let opened = true;
      const make = async (name: string, kind: string, pace = 1) => {
        if (opened) opened = false;
        else { setCreateOpen(true); sfx("pop"); await wait(420 * pace); }
        const input = (await until(() => $("input[placeholder]", dialogHost.current))) as HTMLInputElement;
        await click(input, 500 * pace);
        await typeInput(input, name, 100 * pace);
        await click(await until(() => byText(kind, dialogHost.current, "span").closest("button")!), 500 * pace);
        await wait(200 * pace);
        // An automated channel starts at Nothing, so deploys never pings anyone.
        if (kind === "Automated") { await moveTo(await until(() => byText("Nothing", dialogHost.current)), 500); await hold(900); }
        await click(await until(() => byText("Create channel", dialogHost.current, "button")), 460 * pace);
        await hold(550);
      };
      await make("lounge", "Voice");
      await leave(400);
      await hold(300);
      // The rest pour in while Gryt meditates them into being.
      meditate(true);
      // A friend group's server: hangout, the creative stuff, and games.
      const extra: [string, string, Partial<Channel>][] = [
        ["clips", "clips", {}], ["memes", "memes", {}], ["late-night", "fireflies", { type: "voice" }], ["art", "art", {}], ["music", "music", {}],
        ["photos", "photos", {}], ["lfg", "lfg", {}], ["deep-rock", "deep-rock", {}], ["minecraft", "minecraft", {}],
        ["game-night", "game night", { type: "voice" }],
      ];
      const pos: Record<string, number> = { clips: 12, memes: 13, "late-night": 22, art: 30, music: 31, photos: 32, lfg: 40, "deep-rock": 41, minecraft: 42, "game-night": 43 };
      for (const [n, [id, name, fields]] of extra.entries()) {
        setChannels((cs) => [...cs, ch(id, name, fields)]);
        setItems((is) => [...is, { id: `i-${id}`, kind: "channel", channelId: id, position: pos[id] }]);
        sfx("pop");
        await wait(40);
      }
      await hold(700);
      meditate(false);
      beat("04-folders");
      await say("Hmm, I need to organize these.");
      meditate(true);
      // Gaps open where the folders go, then the folders drop into them and the channels tuck in.
      const folders: [string, string, number, string[]][] = [
        ["f-hang", "Hangout", 5, ["general", "clips", "memes", "lounge", "late-night"]],
        ["f-make", "Creative", 25, ["art", "music", "photos"]],
        ["f-games", "Games", 35, ["lfg", "deep-rock", "minecraft", "game-night"]],
      ];
      setItems((is) => [...is, ...folders.map(([id, , position]) => ({ id: `gap-${id}`, kind: "spacer" as const, spacerHeight: 34, position }))]);
      await wait(650);
      const into = Object.fromEntries(folders.flatMap(([fid, , , chans]) => chans.map((c) => [`i-${c}`, fid])));
      setItems((is) => [
        ...is.filter((i) => i.kind !== "spacer").map((i) => (into[i.id] ? { ...i, parentItemId: into[i.id] } : i)),
        ...folders.map(([id, label, position]) => ({ id, kind: "folder" as const, label, position })),
      ]);
      sfx("pop");
      await hold(1200);
      meditate(false);
      await hold(300);

      // The chat area attaches, and each kind of channel shows what it is for in it.
      void frame(["#layout"], { fill: 0.8, dur: 1100, rx: 5, ry: -7 });
      await wait(150);
      reveal("s-chat", 800);
      await hold(900);
      beat("05-chat");
      await hold(500);
      await leave(400);

      // Act 4: back to general, the member list attaches, and you invite your friends.
      beat("07-invite");
      await say("Time to bring in some friends!", "eyes-happy", "#s-rail", "happy");
      await click(await until(() => byText("general", $("#s-channels"))), 520);
      setView("live");
      await wait(150);
      reveal("s-members", 800);
      await hold(700);
      await click(await until(() => $("#channels button")), 520);
      await wait(250);
      await click(await until(() => byText("Invite people", $('[role="menu"]'))), 520);
      // A synthetic click on a Base UI menu item runs it but leaves the menu open.
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      (document.activeElement as HTMLElement | null)?.blur();
      await wait(100);
      await hold(500);
      await click(await until(() => byText("Copy link", $("#invite"), "button")), 480);
      setCopied(true);
      sfx("pop");
      await hold(500);
      // The invite folds into a paper plane and Gryt sends it off the screen with the force.
      {
        const field = $("#invite input")!;
        pointAt(field);
        setMood("focus");
        plane = { from: stagePoint(field), born: performance.now() };
        sfx("pop");
        await wait(500);
        sfx("whoosh", { dur: 1200 });
        await wait(1300);
        plane = null;
        relax();
        setMood("happy");
        await hold(600);
        setMood("open");
      }
      await leave(350);
      to("ov.invite", 0, 300);
      to("dim", 0, 400);
      beat("08-friends");
      await hold(900);
      void wave(3000);
      for (const [i, f] of FRIENDS.entries()) {
        setMembers((m) => [...m, f]);
        setFeed((l) => [...l, { id: `j-${i}`, who: f.nickname, text: `${f.nickname} joined the server.`, min: 1 + i, system: true }]);
        // Hellos from whoever is already in, so the server is alive from the first minute.
        sfx("pop");
        await hold(130);
      }
      // Then the hellos, one after another, once everyone is in.
      await hold(400);
      for (const [n, [who, text]] of Object.values(HELLOS).entries()) {
        setFeed((l) => [...l, text === "hello-cat"
          ? { id: `h-${n}`, who, text: null, min: 20 + n, attachments: ["hello-cat.png"], enriched_attachments: [{ file_id: "hello-cat.png", mime: "image/png", size: 95_000, original_name: "hello.png", width: 368, height: 324, has_thumbnail: false, local_url: `${location.origin}/motion-assets/people/hello-cat.png` }] }
          : { id: `h-${n}`, who, text, min: 20 + n }]);
        sfx("pop");
        await hold(380);
      }
      await hold(500);
      await say("My friends are here!", undefined, undefined, "happy");
      setMood("open");
      for (const nick of ["Sivert", "Pingy"]) {
        const f = FRIENDS.find((x) => x.nickname === nick)!;
        const row = await until(() => [...$("#s-members")!.querySelectorAll<HTMLElement>(".member-row")].find((r) => r.querySelector(".text-sm")?.textContent?.trim() === nick));
        await touch(row);
        // The row's own open-card look, without the real popover; the card opens level with the row.
        row.setAttribute("data-card-open", "");
        { const host = flat(() => $("#card")!.parentElement!.getBoundingClientRect()); const rr = flat(() => row.getBoundingClientRect()); const k = host.width / $("#card")!.parentElement!.offsetWidth;
          cardTop = Math.max(16, Math.min((rr.top - host.top) / k - 24, $("#card")!.parentElement!.offsetHeight - 560)); }
        setCard(f);
        await wait(60);
        to("ov.card", 1, 600, ease.expo);
        // Beside the card, not over it.
        { const c = flat(() => $("#card")!.getBoundingClientRect()); const st = flat(() => $("#stage")!.getBoundingClientRect()); const k = st.width / W;
          place((c.left - st.left) / k - 110, (c.top - st.top) / k + 120, { dx: -60, dy: -80 }); }
        sfx("pop");
        if (nick === "Sivert") {
          await hold(900);
          // One eye narrowed and a lean in: sizing up the man who made him.
          to("owl.rise", 0.6, 400, ease.out);
          await say("Hmm... who's this weirdo?", undefined, undefined, "wink");
          // Then he flies up to the bio and reads it, squinting, and jolts back when it lands.
          const bio = [...$("#card")!.querySelectorAll<HTMLElement>("*")].reverse().find((e) => e.textContent?.trim() === "Creator of Gryt Chat");
          const b = bio ? stagePoint(bio) : owlPosition();
          to("owl.rise", 0, 300, ease.inOut);
          const cardBox = flat(() => $("#card")!.getBoundingClientRect()), stg = flat(() => $("#stage")!.getBoundingClientRect());
          place((cardBox.left - stg.left) / (stg.width / W) - 70, b.y + 10, { dx: -40, dy: -90 });
          if (bio) lookAt(bio);
          setMood("squint");
          await hold(1300);
          await say("Wait... \"Creator of Gryt\"?", undefined, undefined, "squint");
          setStiffness(60);
          setMood("scared");
          sfx("whoosh", { dur: 300 });
          place(b.x - 430, b.y + 50, { dx: -40, dy: -90 });
          await hold(450);
          setStiffness(5);
          lookAt(null);
          await say("Hold on a second... Dad?!", undefined, undefined, "scared");
          relax();
          to("owl.rise", 0, 400, ease.inOut);
          const hug = wave(1800);
          await say("Hi Dad!", undefined, undefined, "happy");
          await hug;
          setMood("open");
          await hold(500);
        } else await hold(1900);
        to("ov.card", 0, 260);
        row.removeAttribute("data-card-open");
        await wait(300);
      }
      setCard(null);
      setTyping([FRIENDS[0]]);
      await hold(600);
      setTyping([]);
      setFeed((l) => [...l, { id: "m-0", who: "Carlo", text: "Anyone wanna hop on some games? 🎮", min: 9 }]);
      sfx("pop");
      await hold(900);
      setTyping([FRIENDS[1]]);
      await hold(450);
      setTyping([]);
      setFeed((l) => [...l, { id: "m-1", who: "Sivert", text: "yes!! give me **five** minutes", min: 9 }]);
      await hold(700);
      react(":catJAM:", { message_id: "m-0" }, "u-sivert"); sfx("pop");
      await hold(500);
      react(":catJAM:", { message_id: "m-0" }, "u-justin"); sfx("pop");
      await hold(600);
      setFeed((l) => [...l, { id: "m-2", who: "Justin", text: ":kitty_dance: :kitty_dance: :kitty_dance:", min: 9 }]);
      sfx("pop");
      await hold(900);
      react(":KEKW:", { message_id: "m-1" }, "u-carlo"); sfx("pop");
      await hold(900);
      // Gryt reacts too: over Carlo's message, the picker, one of the server's own emoji.
      const mira = await until(() => [...$("#s-chat")!.querySelectorAll<HTMLElement>("*")].reverse().find((e) => e.textContent?.includes("Anyone wanna hop")));
      // Gryt moves just past the right end of the hover bar first, so the bar that comes up is not under him.
      { const st = flat(() => $("#stage")!.getBoundingClientRect()), sk = st.width / W; const c = flat(() => $("#s-chat")!.getBoundingClientRect()); const m = stagePoint(mira);
        place((c.right - st.left) / sk + 55, m.y - 20, { dx: -40, dy: -90 }); await hold(900); }
      await touch(mira);
      await hold(500);
      // Hidden from the frame it is inserted, so it never shows at its default spot before it is moved.
      const hide = new MutationObserver(() => { for (const d of document.querySelectorAll<HTMLElement>("div")) if (d.style.position === "fixed" && d.style.width === "440px" && !d.dataset.placed) d.style.opacity = "0"; });
      hide.observe(document.body, { childList: true, subtree: true });
      await click(await until(() => $('#s-chat button[aria-label="React with another emoji"]')), 520);
      // The picker is position: fixed inside the tilted, scaled film, so it lands off; pin it inside the chat, right-aligned.
      const pk = await until(() => [...document.querySelectorAll<HTMLElement>("div")].find((d) => d.style.position === "fixed" && d.style.width === "440px"));
      await wait(60);
      {
        const r = flat(() => pk.getBoundingClientRect());
        const k = r.width / 440;
        const chat = flat(() => $("#s-chat")!.getBoundingClientRect());
                const dx = (chat.right - 24 * k - r.right) / k, dy = (chat.top + 48 * k - r.top) / k;
        pk.style.left = `${parseFloat(pk.style.left || "0") + dx}px`;
        const top = pk.style.bottom ? parseFloat(getComputedStyle(pk).top) : parseFloat(pk.style.top || "0");
        pk.style.bottom = "";
        pk.style.top = `${top + dy}px`;
        // Gryt steps aside to the picker's left, so its own server row stays in view.
        const st = flat(() => $("#stage")!.getBoundingClientRect()), sk = st.width / W;
        const p2 = flat(() => pk.getBoundingClientRect());
        place((p2.left - st.left) / sk - 90, (p2.top - st.top) / sk + 110, { dx: -60, dy: -80 });
        hide.disconnect();
        pk.dataset.placed = "1";
        pk.style.transition = "opacity 180ms ease-out";
        pk.style.opacity = "1";
      }
      await hold(700);
      await click(await until(() => $('img[src*="/motion-assets/emoji/gryt"]')?.closest<HTMLElement>("button, [role=option], [role=gridcell]")), 600);
      // The pointer "leaves" the message, so its hover bar goes away after the reaction.
      mira.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
      await hold(1100);
      sfx("pop");
      await hold(800);

      beat("09-reply");
      // Your reply, from the box at the bottom of the chat.
      await hold(500);
      const editable = await until(() => $("#composer [contenteditable]"));
      await click(editable, 450);
      await type("I'm in! ", 95);
      await type(":w", 120);
      await wait(260);
      await type("ig", 180);
      await wait(520);
      key(editable, "Enter");
      sfx("pop");
      await hold(500);
      await click(await until(() => $('#composer button[aria-label="Send message"]')), 450);
      await hold(500);
      await hold(600);

      // Your friends head into the lounge; it fills up in the channel list.
      for (const [i, f] of FRIENDS.slice(0, 3).entries()) {
        setClients((c) => ({ ...c, [`c-${i}`]: { serverUserId: f.serverUserId, nickname: f.nickname, isMuted: false, isDeafened: false, color: "#968ff8", streamID: `s-${i}`, hasJoinedChannel: true, voiceChannelId: "lounge", isConnectedToVoice: true, isAFK: false } }));
        sfx("pop");
        await hold(600);
      }
      // Straight off to get dressed from where he is; the lounge line comes once he is back.
      const home = get("c.x");
      await dressUp(
        async () => { sfx("whoosh", { dur: 1400 }); camera({ x: home }, 1400); beat("10-lounge"); await hold(1500); await point("Let's go!", () => byText("lounge", document.getElementById("s-channels"))); },
        () => { sfx("whoosh", { dur: 1400 }); camera({ x: home + 2600 }, 1400); place(960, 540, { dx: 0, dy: -80 }); },
      );
      await click(await until(() => byText("lounge", $("#s-channels"))), 560);
      await hold(800);

      // The whole client, put together piece by piece.
      await hold(2200);
      quiet();
      (window as unknown as { __done: boolean }).__done = true;
    })().catch((e) => console.error("motion:", e));
  }, []);

  const chatTitle = { empty: "general", chat: "general", forum: "support", bot: "deploys", live: "general", voice: "lounge", dm: "Carlo" }[view];
  return (
    <div id="stage" style={{ position: "relative", width: W, height: H, overflow: "hidden", background: "transparent", fontFamily: "var(--gryt-font-sans, inherit)" }}>
      <style>{".gryt-dialog{left:var(--motion-dialog-x,50%)!important;translate:0 -50%!important} .gryt-dialog-backdrop{display:none} #addserver{outline:none!important} #settings-body [role=tabpanel] > div > div:first-child > span.text-sm{display:none} @keyframes motion-pop{from{opacity:0;transform:scale(.4)}to{opacity:1;transform:none}}"}</style>
      <World>
        <Panel k="layout" x={0} y={0} zoom={1.6}>
          <div id="layout" style={{ position: "relative", display: "flex", gap: 16, padding: 16, boxSizing: "border-box", width: 1200, height: 760 }}>
            <Slot id="s-rail" from="up" style={{ flex: "none", background: "transparent", borderRadius: 0, overflow: "visible" }}><Rail servers={servers} /></Slot>
            <Slot id="s-channels" width={200} from="left" style={{ background: "transparent", borderRadius: 0, overflow: "visible" }}>
              <div id="channels" className="flex flex-col h-full w-full items-center gap-4">
                <ServerHeader serverName={servers[0] ?? "Owl City"} serverHost="motion.gryt" onLeave={() => {}} role="owner" canManageChannels onOpenSettings={() => { to("dim", 1, 400); to("ov.settings", 1, 700, ease.expo); sfx("pop"); }} onOpenInvites={() => { to("dim", 1, 400); to("ov.invite", 1, 600, ease.expo); sfx("pop"); }} />
                <div style={{ width: "100%" }}>
                <ChannelList
                  channels={channels} items={items} serverHost="motion.gryt" clients={clients} currentChannelId="" currentServerConnected={null}
                  showVoiceView={false} isConnecting={false} selectedChannelId={selected} onChannelClick={(c) => setSelected(c.id)} clientsSpeaking={{}}
                />
                </div>
              </div>
            </Slot>
            <Slot id="s-chat" from="right" style={{ background: "var(--gryt-neutral-3)", borderRadius: "var(--gryt-radius-lg)" }}>
              <div className="flex min-w-0 grow flex-col p-3" style={{ height: "100%", boxSizing: "border-box" }}>
                <div className="flex min-w-0 items-center gap-2" data-gryt="chat-header" style={{ marginBottom: "16px", paddingBottom: "12px", borderBottom: "1px solid var(--gryt-neutral-6)" }}>
                  <PiChatTeardropTextFill size={18} style={{ color: "var(--gryt-neutral-11)" }} />
                  <span className="min-w-0 truncate text-lg font-bold" style={{ color: "var(--gryt-neutral-12)" }}>{chatTitle}</span>
                </div>
                <div style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: view === "forum" ? "flex-start" : "flex-end" }}>
                  {view === "chat" && <Messages lines={PEOPLE} />}
                  {view === "forum" && <Forum />}
                  {view === "bot" && <Messages lines={AUTOMATED} />}
                  {view === "dm" && <><DirectMessagePrivacyNotice decision={{ kind: "seal" } as never} /><Messages lines={DM} serverHost={EMOJI_HOST} /></>}
                  {view === "voice" && <VoiceGrid people={["Gryt", ...FRIENDS.slice(0, 5).map((f) => f.nickname)]} />}
                  {view === "live" && <><Messages lines={feed} serverHost={EMOJI_HOST} onReaction={react} /><div style={{ height: 22 }}><Typing who={typing} /></div></>}
                </div>
                <div id="composer" style={{ flex: "none", paddingTop: 8 }}>
                  <ChatEditor placeholder={`Message #${chatTitle}`} onSend={(text) => { setFeed((l) => [...l, { id: `me-${l.length}`, who: "Gryt", text, min: 10 }]); sfx("pop"); }} serverHost={EMOJI_HOST} allowFiles />
                </div>
              </div>
            </Slot>
            <Slot id="s-members" width={260} from="right" style={{ background: "transparent", borderRadius: 0 }}><Members members={members} /></Slot>
            <Dim />
            <Overlay id="settings" width={1000}><Settings tab={settingsTab} setTab={setSettingsTab} /></Overlay>
            <Overlay id="invite" width={480}>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ fontWeight: 800, fontSize: 17 }}>Invite people</div>
                <div style={{ display: "flex", gap: 8 }}>
                  <div style={{ flex: 1 }}><TextField readOnly value="gryt.chat/invite/owl-city-7Kq2" /></div>
                  <Button size="small">{copied ? "Copied" : "Copy link"}</Button>
                </div>
              </div>
            </Overlay>
            <CardOverlay card={shownCard} />
          </div>
        </Panel>
      </World>
      <DialogPlacer />
      <Overhead><Wardrobe /><PaperPlane /><Cursor /><Guide /><EndCard /><Caption /><Statement /></Overhead><LiveMembers />
      <AddNewServer showAddServer={addOpen} setShowAddServer={setAddOpen} />
      <CreateChannelDialog open={createOpen} onOpenChange={setCreateOpen} editor={{ createChannel, effectiveSidebarItems: items }} />
    </div>
  );
}

const SETTINGS_TABS = [
  { group: "General", tabs: [{ value: "overview", label: "Overview", Icon: PiGearFill }, { value: "invites", label: "Invites", Icon: PiLinkFill }] },
  { group: "People", tabs: [{ value: "roles", label: "Members", Icon: PiUsersThreeFill }, { value: "role-editor", label: "Role editor", Icon: PiShieldCheckFill }] },
  { group: "Channels", tabs: [{ value: "permission-templates", label: "Channel permissions", Icon: PiShieldCheckFill }] },
];

/** Server settings, drawn with the same Tabs and tab list as ServerSettingsModal. */
function Settings({ tab, setTab }: { tab: string; setTab: (t: string) => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, height: 600 }}>
      <div style={{ fontWeight: 800, fontSize: 18 }}>Server settings</div>
      <Tabs value={tab} onValueChange={(v) => setTab(String(v))} orientation="vertical" style={{ flex: 1, minHeight: 0 }}>
        <div className="flex gap-4 h-full min-w-0 flex-1">
          <div style={{ width: 200, flexShrink: 0 }}>
            <Tabs.List aria-label="Server settings" className="gap-1">
              {SETTINGS_TABS.map((g, i) => (
                <div key={g.group} style={{ display: "contents" }}>
                  <span className="text-xs font-bold text-gryt-muted" style={{ padding: "0 12px", marginTop: i ? 12 : 0 }}>{g.group}</span>
                  {g.tabs.map(({ value, label, Icon }) => <Tabs.Tab key={value} value={value}><Icon size={16} />{label}</Tabs.Tab>)}
                </div>
              ))}
              <Tabs.Indicator />
            </Tabs.List>
          </div>
          <div id="settings-body" style={{ flex: 1, overflow: "hidden", minWidth: 0 }}>
            <Tabs.Panel value="overview"><span className="text-sm text-gryt-muted">Owl City · running on this computer</span></Tabs.Panel>
            <Tabs.Panel value="role-editor"><RoleEditor /></Tabs.Panel>
            <Tabs.Panel value="permission-templates"><div style={{ fontWeight: 700, fontSize: 14, marginBottom: 12 }}>Team</div><FolderPermissions /></Tabs.Panel>
          </div>
        </div>
      </Tabs>
    </div>
  );
}

/** After the nth join, who says what. */
const HELLOS: Record<number, [string, string]> = {
  1: ["Carlo", "Yoooo"],
  2: ["Sivert", "Hey! :kitty_dance:"],
  3: ["Justin", "hello-cat"],
  4: ["Pingy", "owl city?? love it"],
  6: ["Justin", ":catJAM:"],
  9: ["Leo", "someone put Fireflies on in the lounge 🎶"],
  11: ["Sable", "🦉✨✨✨"],
};

let cardTop = 90;

let caption = { text: "", at: 0 };
/** A few keywords per beat of the hero cut, low on the frame, one at a time. */
function cue(text: string) { caption = { text, at: performance.now() }; }

function Caption() {
  useFrame();
  if (!caption.text) return null;
  const p = Math.min(1, (performance.now() - caption.at) / 350);
  const e = ease.out(p);
  return (
    <div key={caption.text} style={{ position: "absolute", left: 0, right: 0, bottom: 70, textAlign: "center", zIndex: 60, opacity: e, transform: `translateY(${(1 - e) * 14}px)` }}>
      <span style={{ display: "inline-block", padding: "12px 26px", borderRadius: 999, background: "color-mix(in oklab, var(--gryt-neutral-1) 82%, transparent)",
        color: "var(--gryt-neutral-12)", fontSize: 40, fontWeight: 800, letterSpacing: "-0.02em", boxShadow: "0 20px 60px rgba(0,0,0,.45)" }}>{caption.text}</span>
    </div>
  );
}

let statement = { text: "", at: 0 };
/** A full-frame line of type between the UI moments: what makes Gryt different, word by word. */
async function say2(text: string, ms = 2200) {
  statement = { text, at: performance.now() };
  to("dim", 1, 350, ease.out);
  sfx("whoosh", { dur: 350 });
  await hold(ms);
  statement = { text: "", at: performance.now() };
  to("dim", 0, 350, ease.inOut);
  await hold(250);
}

function Statement() {
  useFrame();
  if (!statement.text) return null;
  const t = performance.now() - statement.at;
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 55, padding: "0 220px", textAlign: "center" }}>
      <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.08, color: "var(--gryt-neutral-12)" }}>
        {statement.text.split(" ").map((w, i) => {
          const p = ease.out(Math.max(0, Math.min(1, (t - i * 70) / 320)));
          return <span key={i} style={{ display: "inline-block", marginRight: "0.25em", opacity: p, transform: `translateY(${(1 - p) * 26}px)` }}>{w}</span>;
        })}
      </div>
    </div>
  );
}

/** The name under Gryt at the very end, where the logo ring is Gryt himself. */
function EndCard() {
  useFrame();
  const o = get("end.o", 0);
  if (o < 0.01) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top: 640, textAlign: "center", opacity: o, transform: `translateY(${(1 - o) * 16}px)`, zIndex: 50,
      color: "var(--gryt-neutral-12)", fontSize: 72, fontWeight: 800, letterSpacing: "-0.03em" }}>Gryt Chat</div>
  );
}

let plane: { from: { x: number; y: number }; born: number } | null = null;

/** The invite as a paper plane: it folds up where the link was, then sails off the right edge. */
function PaperPlane() {
  useFrame();
  if (!plane) return null;
  const t = performance.now() - plane.born;
  const fold = Math.min(1, ease.spring(Math.min(1, t / 450)));
  const p = Math.max(0, Math.min(1, (t - 500) / 1200));
  const e = ease.in(p);
  const x = plane.from.x + e * (W + 300 - plane.from.x) - Math.sin(p * Math.PI) * 40;
  const y = plane.from.y - Math.sin(p * Math.PI * 0.9) * 260 + p * 40;
  const dx = W + 300 - plane.from.x, dy = -Math.cos(p * Math.PI * 0.9) * 260 * Math.PI * 0.9 + 40;
  const angle = p > 0 ? (Math.atan2(dy, dx) * 180) / Math.PI : -8;
  return (
    <svg width="84" height="84" viewBox="0 0 24 24" style={{ position: "absolute", left: x - 42, top: y - 42, zIndex: 48, transform: `rotate(${angle}deg) scale(${fold})`, filter: "drop-shadow(0 10px 16px rgba(0,0,0,.45))" }}>
      <path d="M2 11.5 22 3l-6.5 18-4-7.2z" fill="#f4f2ff" />
      <path d="M11.5 13.8 22 3 9.2 15.6l1 4.6z" fill="#cfc9f5" />
    </svg>
  );
}

/** A member card opened from the list, the way it pops out beside it in the app. */
function CardOverlay({ card }: { card: (typeof FRIENDS)[number] | null }) {
  useFrame();
  const p = get("ov.card", 0);
  return (
    <div id="card" style={{ position: "absolute", right: 262, top: cardTop, width: 320, opacity: p, transform: `translateX(${(1 - p) * 24}px) scale(${0.96 + 0.04 * p})`, visibility: p <= 0.001 ? "hidden" : "visible" }}>
      {card && <Card member={card} />}
      <LiveCard name={p > 0.01 ? card?.nickname ?? null : null} />
    </div>
  );
}
