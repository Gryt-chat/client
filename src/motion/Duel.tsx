import { createGrytTheme, grytTheme, grytThemeToOptions } from "@gryt/ui";
import { type ReactNode, useEffect } from "react";

import { useSettings } from "@/settings";

import { ScreenShareSettings } from "../packages/settings/src/components/screenShareSettings";
import { VsEnd } from "./Compare";
import { Card } from "./people";
import { useFrame } from "./stage";

// "Discord vs Gryt" on STRUCT (slowed): film 0 is song beat 32, so beat n lands at (n - 32) * B.
const B = 60 / 115, bt = (n: number) => (n - 32) * B;
export const SONG_START = 0.04 + 32 * B, LEN = bt(84) + 3.9;
const PW = 1080, PH = 1920, P = 1600;
const A = "/motion-assets/free/";
const clamp = (v: number, a = 0, c = 1) => Math.min(c, Math.max(a, v));
const bez = (x1: number, y1: number, x2: number, y2: number) => (u: number) => {
  let a = 0, b = 1, m = u;
  for (let i = 0; i < 24; i++) { m = (a + b) / 2; const x = 3 * (1 - m) ** 2 * m * x1 + 3 * (1 - m) * m * m * x2 + m ** 3; if (x < u) a = m; else b = m; }
  return 3 * (1 - m) ** 2 * m * y1 + 3 * (1 - m) * m * m * y2 + m ** 3;
};
const inOut = bez(0.65, 0, 0.35, 1), snap = bez(0.7, 0, 0.2, 1), out = bez(0.16, 1, 0.3, 1);
const spring = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - Math.exp(-7 * u) * Math.cos(10 * u));

type Cam = { x: number; y: number; d: number; pan: number; tilt: number; roll: number };
type Key = [t: number, cam: Cam, ease?: (u: number) => number];
const DX = 620, ROW = 1500, IY = -ROW;
const on = (x: number, y: number, d: number, pan = 0, tilt = 8, roll = 0): Cam => ({ x, y, d, pan, tilt, roll });

const ROUNDS: { title: string; discord: ReactNode; gryt: (t: number) => ReactNode; tag?: string }[] = [
  { title: "Screen share", discord: <img src={`${A}d-golive-menu.png`} style={{ width: 860 }} />, gryt: () => <Share /> },
  { title: "Avatar", discord: <img src={`${A}d-avatar.png`} style={{ width: 760 }} />, gryt: () => <div style={{ zoom: 2.3 }}><Card member={member("juniper")} /></div> },
  { title: "Profile banner", discord: <img src={`${A}d-profile.png`} style={{ height: 1180 }} />, gryt: () => <div style={{ zoom: 2.3 }}><Card member={member("itachi")} /></div> },
  { title: "Emojis", discord: <img src={`${A}d-emoji.png`} style={{ width: 760 }} />, gryt: (t) => <Clip src="g-emojis.mp4" t={t} w={900} /> },
  { title: "Themes", discord: <img src={`${A}d-themes.png`} style={{ width: 860 }} />, gryt: (t) => <Themes t={t} /> },
  { title: "Channel types", discord: <img src={`${A}d-channels.png`} style={{ width: 760 }} />, gryt: () => <img src={`${A}g-channels.png`} style={{ width: 760 }} /> },
  { title: "Plugins", discord: <NoPlugins />, gryt: () => <img src={`${A}g-plugins.webp`} style={{ width: 900, borderRadius: 24 }} /> },
];
const R0 = 56, rt = (r: number) => bt(R0 + 4 * r), END = bt(84);

const KEYS: Key[] = [
  [0, on(-DX, IY, 1900, -10, 18, -2)],
  [bt(36), on(-DX, IY, 1450, -6, 12, -1), inOut],
  [bt(40), on(-DX, IY + 40, 1150, -3, 8, 0), inOut],
  [bt(47.75), on(-DX, IY + 40, 1050, -2, 6, 0), out],
  [bt(48), on(DX, IY, 1500, 10, 10, 2), snap],
  [bt(55.75), on(DX, IY, 1250, 6, 8, 1), out],
];
ROUNDS.forEach((_, r) => {
  const t0 = rt(r), y = r * ROW;
  KEYS.push([t0, on(-DX, y, 1450, -8, 12, -1), snap]);
  KEYS.push([t0 + B * 1.75, on(-DX, y, 1180, -4, 8, 0), out]);
  KEYS.push([t0 + B * 2, on(DX, y, 1450, 8, 10, 1), snap]);
  KEYS.push([t0 + B * 3.75, on(DX, y, 1250, 4, 8, 0), out]);
});
KEYS.push([END, on(0, 6 * ROW + 900, 2600, 0, 30, 0), snap]);

function camAt(t: number): Cam {
  let i = KEYS.findIndex((k) => k[0] > t);
  if (i === -1) return KEYS[KEYS.length - 1][1];
  if (i === 0) return KEYS[0][1];
  const [ta, a] = KEYS[i - 1], [tb, b, e = inOut] = KEYS[i];
  const u = e(clamp((t - ta) / (tb - ta)));
  const l = (k: keyof Cam) => a[k] + (b[k] - a[k]) * u;
  return { x: l("x"), y: l("y"), d: l("d"), pan: l("pan"), tilt: l("tilt"), roll: l("roll") };
}

const SAVED: { slug: string; nickname: string; status?: string; statusLine?: string; bio?: string; pronouns?: string; cardStyle?: unknown; avatarFileId?: string; bannerFileId?: string; avatarVideo?: boolean; bannerVideo?: boolean }[] =
  await fetch("/motion-assets/cards/cards.json").then((r) => r.json());
function member(slug: string) {
  const c = SAVED.find((s) => s.slug === slug)!;
  return { serverUserId: `u-${slug}`, nickname: c.nickname, status: c.status ?? "online", statusLine: c.statusLine || undefined, bio: c.bio || undefined, pronouns: c.pronouns || null, isMuted: false, isDeafened: false, color: "#968ff8", isConnectedToVoice: false, hasJoinedChannel: false, streamID: "", role: "member", cardStyle: c.cardStyle, avatarFileId: c.avatarFileId, bannerFileId: c.bannerFileId, avatarVideo: c.avatarVideo, bannerVideo: c.bannerVideo } as unknown as Parameters<typeof Card>[0]["member"];
}

function Clip({ src, t, w }: { src: string; t: number; w: number }) {
  return <video src={`${A}${src}`} muted playsInline autoPlay style={{ width: w, borderRadius: 24, display: "block" }} data-t={t} />;
}

function Share() {
  const { screenShareQuality, screenShareFps, setScreenShareQuality, setScreenShareFps } = useSettings();
  useEffect(() => { if (screenShareQuality !== "4k") setScreenShareQuality("4k"); if (screenShareFps !== 60) setScreenShareFps(60); });
  return <div style={{ width: 640, zoom: 1.45, background: "var(--gryt-neutral-2)", borderRadius: 20, padding: "22px 26px", maxHeight: 330, overflow: "hidden" }}><ScreenShareSettings /></div>;
}

const THEME_CLIPS = ["aurora", "rose", "amber", "ocean"];
function Themes({ t }: { t: number }) {
  return (
    <div style={{ position: "relative", width: 900, height: 600 }}>
      {THEME_CLIPS.map((c, i) => <img key={c} src={`${A}g-theme-${c}.jpg`} style={{ position: "absolute", inset: 0, width: 900, opacity: i === clamp(Math.floor((t - rt(4) - 2 * B) / (B / 2)), 0, 3) ? 1 : 0 }} />)}
    </div>
  );
}

function NoPlugins() {
  return (
    <div style={{ width: 760, padding: "48px 52px", borderRadius: 28, background: "#2b2d31", color: "#dbdee1", fontFamily: "system-ui, sans-serif", display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ fontSize: 44, fontWeight: 800 }}>Plugins</div>
      <div style={{ fontSize: 30, color: "#949ba4", lineHeight: 1.35 }}>Discord has no plugin support.<br />Modded clients break its terms.</div>
    </div>
  );
}

function Plane({ x, y, children, show = 1, dim = 0, tag, grey }: { x: number; y: number; children: ReactNode; show?: number; dim?: number; tag: string; grey?: boolean }) {
  return (
    <div style={{ position: "absolute", left: 0, top: 0, transform: `translate3d(${x}px, ${y}px, ${(1 - show) * -200}px) translate(-50%, -50%) scale(${0.9 + 0.1 * show})`, opacity: clamp(show * 1.5), filter: dim ? `brightness(${1 - 0.55 * dim})` : undefined, display: "flex", flexDirection: "column", alignItems: "center", gap: 26, width: "max-content" }}>
      <div style={{ borderRadius: 26, overflow: "hidden", boxShadow: grey ? "0 30px 80px rgba(0,0,0,.6)" : "0 0 0 3px var(--gryt-accent-9), 0 30px 90px var(--gryt-accent-a6)" }}>{children}</div>
      <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", whiteSpace: "nowrap", color: grey ? "#949ba4" : "var(--gryt-accent-11)", display: "flex", alignItems: "center", gap: 14 }}>
        {!grey && <img src="/logo.svg" style={{ width: 48, height: 48 }} />}{tag}
      </div>
    </div>
  );
}

export function Duel() {
  useFrame();
  const t = performance.now() / 1000;
  useEffect(() => {
    const vars = createGrytTheme(grytThemeToOptions(grytTheme, "dark")) as Record<string, string>;
    document.documentElement.classList.add("dark");
    for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
  }, []);
  useEffect(() => { if (t >= LEN) (window as unknown as { __done: boolean }).__done = true; });
  const cam = camAt(t);
  const land = (at: number) => spring(clamp((t - at) / 0.45));
  // Each Gryt landing kicks the frame once; nothing shakes on its own.
  const kicks = [bt(48), ...ROUNDS.map((_, r) => rt(r) + 2 * B)];
  const k = kicks.reduce((s, at) => (t >= at && t < at + 0.27 ? 14 * (1 - (t - at) / 0.27) ** 2 : s), 0);
  const sx = k * Math.sin(t * 90), sy = k * Math.cos(t * 77);
  const round = ROUNDS.findIndex((_, r) => t >= rt(r) && t < rt(r + 1));
  const hud = (at: number, len: number) => clamp((t - at) / 0.25) * clamp((at + len - t) / 0.25);
  const ended = t >= END;

  return (
    <div id="stage" style={{ position: "relative", width: PW, height: PH, overflow: "hidden", background: "var(--gryt-bg)", perspective: P, fontFamily: "var(--gryt-font-sans, inherit)" }}>
      <div style={{ position: "absolute", left: PW / 2 + sx, top: PH / 2 + sy, transformStyle: "preserve-3d", transform: `translateZ(${P - cam.d}px) rotateX(${cam.tilt}deg) rotateY(${cam.pan}deg) rotateZ(${cam.roll}deg) translate3d(${-cam.x}px, ${-cam.y}px, 0)` }}>
        <Plane x={-DX} y={IY} tag="Discord" grey dim={clamp((t - bt(48)) / 0.3)}>
          <div style={{ position: "relative" }}>
            <img src={`${A}d-chat.png`} style={{ width: 1000, display: "block" }} />
            <img src={`${A}d-age-wall.png`} style={{ position: "absolute", left: 120, top: 260, width: 760, opacity: clamp((t - bt(36)) / 0.2), transform: `scale(${0.92 + 0.08 * out(clamp((t - bt(36)) / 0.4))})` }} />
            <img src={`${A}d-age-confirm.png`} style={{ position: "absolute", left: 250, top: 40, width: 500, opacity: clamp((t - bt(40)) / 0.2), transform: `translateY(${(1 - out(clamp((t - bt(40)) / 0.5))) * 60}px)`, boxShadow: "0 40px 120px rgba(0,0,0,.7)", borderRadius: 18 }} />
          </div>
        </Plane>
        <Plane x={DX} y={IY} tag="Gryt" show={land(bt(48))}><Clip src="g-typing.mp4" t={t} w={620} /></Plane>
        {ROUNDS.map((r, i) => {
          const t0 = rt(i);
          if (t < t0 - 1.2 || t > t0 + 6) return null;
          return [
            <Plane key={`d${i}`} x={-DX} y={i * ROW} tag="Discord · free" grey show={land(t0 - 0.15)} dim={clamp((t - t0 - 2 * B) / 0.25)}>{r.discord}</Plane>,
            <Plane key={`g${i}`} x={DX} y={i * ROW} tag="Gryt · free" show={land(t0 + 2 * B)}>{r.gryt(t)}</Plane>,
          ];
        })}
      </div>
      {!ended && <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "radial-gradient(ellipse at 50% 45%, transparent 55%, rgba(0,0,0,.45) 100%)" }} />}
      <div style={{ position: "absolute", left: 0, right: 0, top: 150, textAlign: "center", fontSize: 54, fontWeight: 800, color: "#fff", textShadow: "0 4px 30px rgba(0,0,0,.8)", opacity: hud(bt(36), bt(48) - bt(36)) }}>Discord wants my ID<br /><span style={{ fontWeight: 600, fontSize: 38, color: "#b5bac1" }}>for a server I've been in for years</span></div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 150, textAlign: "center", fontSize: 54, fontWeight: 800, color: "var(--gryt-accent-11)", textShadow: "0 4px 30px rgba(0,0,0,.8)", opacity: hud(bt(48), bt(56) - bt(48)) }}>Gryt never asks</div>
      {round >= 0 && !ended && (
        <div style={{ position: "absolute", left: 0, right: 0, top: 140, textAlign: "center", opacity: hud(rt(round), 4 * B) }}>
          <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "0.2em", color: "#b5bac1" }}>{round + 1} / {ROUNDS.length}</div>
          <div style={{ fontSize: 72, fontWeight: 900, letterSpacing: "-0.03em", color: "#fff", textShadow: "0 4px 30px rgba(0,0,0,.8)" }}>{ROUNDS[round].title}</div>
        </div>
      )}
      {ended && <VsEnd t={t - END} />}
      <style>{"#stage img, #stage video { max-width: none; height: auto; }"}</style>
    </div>
  );
}
