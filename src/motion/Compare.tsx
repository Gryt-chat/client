import { createGrytTheme, grytPresets, grytTheme, grytThemeToOptions } from "@gryt/ui";
import { type ReactNode, useEffect } from "react";

import { PiCheckCircleFill, PiXCircleFill } from "../lib/icons";
import FREE from "../../../free/freeCuts.json";
import { PH, PW } from "./Plate";
import { useFrame } from "./stage";

// "Discord free vs Gryt" cards: ?shot=vs-<row>, or ?shot=vs-end. Their clock starts at 0.
const B = FREE.beat;
const clamp = (v: number, a = 0, c = 1) => Math.min(c, Math.max(a, v));
const spring = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - Math.exp(-6 * u) * Math.cos(9 * u));
const at = (t: number, d: number, dur = 0.35) => spring(clamp((t - d) / dur));
const RED = "#e5484d", GREEN = "#46a758";

type Mark = [label: string, ok: boolean];
type Row = { title: string; discord: Mark[]; gryt: Mark[]; show?: (t: number) => ReactNode; note?: string };

const media = (src: string, style: React.CSSProperties) =>
  src.endsWith(".mp4") ? <video src={src} muted loop autoPlay playsInline style={{ objectFit: "cover", ...style }} /> : <img src={src} alt="" style={{ objectFit: "cover", ...style }} />;

const AVATAR = "/motion-assets/cards/card-mwjrrb0t.mp4", BANNER = "/motion-assets/cards/card-mwjsslf8.mp4", BANNER_AVATAR = "/motion-assets/cards/card-mwjst52o.jpg";
const THEMES = grytPresets.map((p) => createGrytTheme(grytThemeToOptions(p.theme, "dark")) as Record<string, string>);

export const ROWS: Record<string, Row> = {
  share: {
    title: "Screen share",
    discord: [["720p", true], ["30 FPS", true], ["1080p", false], ["60 FPS", false], ["4K", false]],
    gryt: [["720p", true], ["1080p", true], ["1440p", true], ["4K", true], ["60 FPS", true], ["144 FPS", true], ["240 FPS", true]],
    note: "144 and 240 FPS sit behind an experimental setting",
  },
  avatar: {
    title: "Your avatar",
    discord: [["PNG", true], ["JPG", true], ["GIF", false], ["MP4", false], ["WEBM", false]],
    gryt: [["PNG", true], ["JPG", true], ["GIF", true], ["MP4", true], ["WEBM", true]],
    show: () => media(AVATAR, { width: 320, height: 320, borderRadius: "50%", border: "6px solid var(--gryt-accent-9)" }),
  },
  banner: {
    title: "Profile banner",
    discord: [["Colour", true], ["Image", false], ["Video", false]],
    gryt: [["Colour", true], ["Image", true], ["GIF", true], ["Video", true]],
    show: () => (
      <div style={{ width: 560, borderRadius: 28, overflow: "hidden", background: "var(--gryt-neutral-2)", boxShadow: "0 0 0 1px var(--gryt-neutral-5)" }}>
        {media(BANNER, { width: 560, height: 200, display: "block" })}
        <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "0 24px 22px", marginTop: -48 }}>
          {media(BANNER_AVATAR, { width: 104, height: 104, borderRadius: "50%", border: "6px solid var(--gryt-neutral-2)" })}
          <div style={{ fontSize: 36, fontWeight: 800, color: "var(--gryt-neutral-12)", marginTop: 40 }}>Itachi</div>
        </div>
      </div>
    ),
  },
  emoji: {
    title: "Custom emojis",
    discord: [["In their own server", true], ["In other servers", false]],
    gryt: [["In their own server", true], ["In other servers", true]],
    show: () => (
      <div style={{ display: "flex", gap: 22 }}>
        {["catJAM", "kitty_dance", "vibecat", "goofy_ah_cat", "KEKW"].map((e) => <img key={e} src={`/motion-assets/emoji/${e}.webp`} alt="" style={{ width: 88, height: 88 }} />)}
      </div>
    ),
    note: "unless a server owner turns it off",
  },
  themes: {
    title: "App themes",
    discord: [["Dark", true], ["Light", true], ["Colour themes", false]],
    gryt: [[`${grytPresets.length} themes`, true]],
    show: (t) => (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 64px)", gap: 14 }}>
        {THEMES.map((v, i) => (
          <div key={i} style={{ width: 64, height: 64, borderRadius: 16, background: v["--gryt-bg"], boxShadow: `inset 0 -22px 0 ${v["--gryt-accent-9"]}`, opacity: at(t, B + i * (B / 16), 0.2), transform: `scale(${0.6 + 0.4 * at(t, B + i * (B / 16), 0.25)})` }} />
        ))}
      </div>
    ),
  },
};

function Chip({ label, ok, show, grey }: { label: string; ok: boolean; show: number; grey?: boolean }) {
  const Icon = ok ? PiCheckCircleFill : PiXCircleFill;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 26px", borderRadius: 999, fontSize: 40, fontWeight: 700, background: grey ? "rgba(255,255,255,.05)" : "var(--gryt-accent-a3)", color: grey ? (ok ? "var(--gryt-neutral-11)" : "var(--gryt-neutral-9)") : "var(--gryt-neutral-12)", textDecoration: ok ? undefined : "line-through", opacity: clamp(show * 1.4), transform: `scale(${0.7 + 0.3 * show})` }}>
      <Icon size={44} style={{ color: ok ? GREEN : RED, flex: "none" }} />
      {label}
    </div>
  );
}

function Panel({ who, children, show, grey }: { who: ReactNode; children: ReactNode; show: number; grey?: boolean }) {
  return (
    <div style={{ width: 940, padding: "36px 40px 44px", borderRadius: 40, background: grey ? "#1e1f22" : "var(--gryt-neutral-2)", boxShadow: grey ? "0 0 0 2px #2b2d31" : "0 0 0 3px var(--gryt-accent-9), 0 30px 80px var(--gryt-accent-a5)", opacity: clamp(show * 1.5), transform: `translateY(${(1 - show) * 80}px)`, display: "flex", flexDirection: "column", gap: 26 }}>
      <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: grey ? "#949ba4" : "var(--gryt-accent-11)", display: "flex", alignItems: "center", gap: 14 }}>{who}</div>
      {children}
    </div>
  );
}

// Crosses land a sixteenth before the beat they share with a tick, so the Gryt side always takes the hit.
export function VsCard({ row, t }: { row: Row; t: number }) {
  const title = at(t, 0), dPanel = at(t, B / 4), gPanel = at(t, B);
  return (
    <div style={{ position: "absolute", inset: 0, background: "var(--gryt-bg)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 56 }}>
      <div style={{ fontSize: 96, fontWeight: 900, letterSpacing: "-0.04em", color: "var(--gryt-neutral-12)", opacity: title, transform: `translateY(${(1 - title) * 40}px)` }}>{row.title}</div>
      <Panel who="Discord · free" show={dPanel} grey>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
          {row.discord.map(([l, ok], i) => <Chip key={l} label={l} ok={ok} grey show={at(t, B / 2 + i * (B / 8) - (ok ? 0 : B / 16), 0.25)} />)}
        </div>
      </Panel>
      <Panel who={<><img src="/logo.svg" alt="" style={{ width: 44, height: 44 }} />Gryt · free</>} show={gPanel}>
        {row.show && <div style={{ display: "flex", justifyContent: "center", opacity: gPanel }}>{row.show(t)}</div>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
          {row.gryt.map(([l, ok], i) => <Chip key={l} label={l} ok={ok} show={at(t, B * 1.5 + i * (B / 4), 0.25)} />)}
        </div>
        {row.note && <div style={{ fontSize: 24, color: "var(--gryt-neutral-10)", opacity: at(t, B * 3) }}>{row.note}</div>}
      </Panel>
    </div>
  );
}

export function VsHook({ t }: { t: number }) {
  const a = at(t, 0), b = at(t, B);
  return (
    <div style={{ position: "absolute", inset: 0, background: "var(--gryt-bg)", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", gap: 30, textAlign: "center", padding: 80 }}>
      <div style={{ fontSize: 84, fontWeight: 800, lineHeight: 1.1, color: "var(--gryt-neutral-11)", opacity: a, transform: `translateY(${(1 - a) * 40}px)` }}>What Discord<br />charges for</div>
      <div style={{ fontSize: 132, fontWeight: 900, letterSpacing: "-0.04em", lineHeight: 1, color: "var(--gryt-accent-11)", opacity: b, transform: `scale(${0.8 + 0.2 * b})` }}>free on Gryt</div>
    </div>
  );
}

export function VsEnd({ t }: { t: number }) {
  const owl = at(t, 0, 0.6), a = at(t, B / 2), b = at(t, B), url = at(t, B * 2);
  return (
    <div style={{ position: "absolute", inset: 0, background: "var(--gryt-bg)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 30 }}>
      <img src="/logo.svg" alt="" style={{ width: 300, height: 300, transform: `scale(${0.85 + 0.15 * owl})`, opacity: clamp(owl * 1.6) }} />
      <div style={{ fontSize: 120, fontWeight: 900, letterSpacing: "-0.04em", lineHeight: 1, color: "var(--gryt-neutral-12)", opacity: a, transform: `translateY(${(1 - a) * 30}px)` }}>Every feature.</div>
      <div style={{ fontSize: 150, fontWeight: 900, letterSpacing: "-0.04em", lineHeight: 1, color: "var(--gryt-accent-11)", opacity: b, transform: `scale(${0.8 + 0.2 * b})` }}>Free.</div>
      <div style={{ position: "absolute", bottom: 170, fontSize: 40, fontFamily: "var(--font-mono, monospace)", color: "var(--gryt-accent-11)", opacity: url }}>gryt.chat</div>
    </div>
  );
}

/** The page for a vs- shot: same stage size and clock as Plate, with the default Gryt theme. */
export function Vs() {
  useFrame();
  const t = performance.now() / 1000, id = new URLSearchParams(location.search).get("shot")!.slice(3);
  useEffect(() => {
    const vars = createGrytTheme(grytThemeToOptions(grytTheme, "dark")) as Record<string, string>;
    document.documentElement.classList.add("dark");
    for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
  }, []);
  useEffect(() => { if (t >= FREE.clipLen) (window as unknown as { __done: boolean }).__done = true; });
  return (
    <div id="stage" style={{ position: "relative", width: PW, height: PH, overflow: "hidden", fontFamily: "var(--gryt-font-sans, inherit)" }}>
      {id === "hook" ? <VsHook t={t} /> : id === "end" ? <VsEnd t={t} /> : <VsCard row={ROWS[id]} t={t} />}
    </div>
  );
}
