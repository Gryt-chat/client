import { contrastRatio, DM_THEME_MAX_BYTES, DM_THEME_PATTERN_IDS, type DmTheme, type DmThemeBackground, type DmThemeFill, dmThemeLook, type DmThemeMode, dmThemeText, dmThemeTokens, parseDmTheme } from "@gryt/core";
import { Avatar, Button, type CardStyle, createGrytTheme, Dialog, isTunable, PatternPicker, PatternTuning, Tabs, Toggle, ToggleGroup, usePatternAssets } from "@gryt/ui";
import { Palette, Shuffle, SquaresFour, Warning } from "@phosphor-icons/react";
import { type ReactNode, useMemo, useState } from "react";

import { useTheme } from "@/common";

import { cardStyleOf, dmPatternLayer, paint, patternOf } from "../utils/dmThemeOverride";

type Kind = "solid" | "gradient";
interface Draft { sent: Kind; a: string; b: string; bg: Kind | "none"; bg1: string; bg2: string; style: CardStyle }

const PATTERN_IDS = ["none", ...DM_THEME_PATTERN_IDS];
const NO_OWL = { nickname: "" };
const SURPRISE_FROM = ["#be185d", "#1d4ed8", "#15803d", "#6d28d9"];
const SURPRISE_TO = ["#9333ea", "#0369a1", "#0f766e", "#c2410c"];
const any = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const hex = (c: number[]) => `#${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: string, b: string, t: number) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));

/** Darker until white text reads on it, or lighter until black does. */
function shade(h: string, toWhite: boolean): string {
  let c = rgb(h);
  for (let i = 0; i < 60 && contrastRatio(hex(c), toWhite ? "#ffffff" : "#000000") < 4.5; i++) c = c.map((v) => (toWhite ? v * 0.97 : v + (1 - v) * 0.06));
  return hex(c);
}

const fillOf = (kind: Kind, from: string, to: string): DmThemeFill => (kind === "solid" ? { kind, color: from } : { kind, from, to });

function draftOf(theme: DmTheme | null, mode: DmThemeMode): Draft {
  if (!theme) return { sent: "gradient", a: "#0f766e", b: "#1d4ed8", bg: "solid", bg1: "#061213", bg2: "#0b1430", style: cardStyleOf(undefined) };
  const { sent, background } = dmThemeLook(theme, mode);
  const [a, b = a] = sent.kind === "solid" ? [sent.color] : [sent.from, sent.to];
  const stops: Record<DmThemeBackground["kind"], string[]> = {
    none: ["#061213"], solid: background.kind === "solid" ? [background.color] : [], gradient: background.kind === "gradient" ? [background.from, background.to] : [],
  };
  const [bg1, bg2 = bg1] = stops[background.kind];
  return { sent: sent.kind, a, b, bg: background.kind, bg1, bg2, style: cardStyleOf(theme.pattern) };
}

/** The theme to store, or null while its bubbles can't be read. */
function themeOf(d: Draft, mode: DmThemeMode): DmTheme | null {
  const background: DmThemeBackground = d.bg === "none" ? { kind: "none" } : fillOf(d.bg, d.bg1, d.bg2);
  const surface = d.bg === "gradient" ? d.bg2 : d.bg1;
  const received = d.bg === "none" ? (createGrytTheme({ appearance: mode }) as Record<string, string>)["--gryt-neutral-4"] : mix(surface, mode === "dark" ? "#ffffff" : "#000000", 0.1);
  const theme = parseDmTheme({ id: "custom", sent: fillOf(d.sent, d.a, d.b), received, background, pattern: patternOf(d.style) });
  return theme && JSON.stringify(theme).length <= DM_THEME_MAX_BYTES ? theme : null;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <span className="text-sm font-bold text-gryt-text">{title}</span>
      {children}
    </section>
  );
}

function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as T)} className="self-start">
      <Tabs.List aria-label={label}>
        {options.map(([v, text]) => <Tabs.Tab key={v} value={v}>{text}</Tabs.Tab>)}
        <Tabs.Indicator />
      </Tabs.List>
    </Tabs>
  );
}

function Well({ label, value, warn, onChange }: { label: string; value: string; warn?: boolean; onChange: (v: string) => void }) {
  return (
    <input
      type="color"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 w-11 cursor-pointer rounded-(--gryt-radius-sm) border bg-gryt-surface p-0.5"
      style={{ borderColor: warn ? "var(--gryt-warning)" : "var(--gryt-border)" }}
    />
  );
}

/** A small chat in the theme as one mode draws it: what the other person sees too. */
function Preview({ theme, mode, peerName, assets }: { theme: DmTheme | null; mode: DmThemeMode; peerName: string; assets: ReturnType<typeof usePatternAssets> }) {
  const app = createGrytTheme({ appearance: mode, color: theme ? dmThemeTokens(theme, mode) : undefined }) as Record<string, string>;
  const look = theme && dmThemeLook(theme, mode);
  const chat = app["--gryt-neutral-3"];
  const layer = theme?.pattern && dmPatternLayer(theme.pattern, chat, app["--gryt-muted"], mode, assets);
  const sent = look ? paint(look.sent) : app["--gryt-accent-4"];
  const received = look?.received ?? app["--gryt-neutral-4"];
  const bubble = (text: string, mine: boolean) => (
    <span
      className="max-w-[75%] px-3 py-2 text-[13px] leading-[1.4]"
      style={{ alignSelf: mine ? "flex-end" : "flex-start", borderRadius: 18, background: mine ? sent : received, color: look ? dmThemeText(mine ? look.sent : { kind: "solid", color: received }) : app["--gryt-text"] }}
    >
      {text}
    </span>
  );
  const bare = (text: string, align: "center" | "flex-start") => (
    <span className="rounded-full px-2.5 py-0.5 text-xs" style={{ alignSelf: align, color: app["--gryt-muted"], background: layer?.image ? layer.backdrop : undefined }}>{text}</span>
  );
  const accent = app["--gryt-accent-9"];
  return (
    <div className="flex flex-col gap-2.5 overflow-hidden rounded-(--gryt-radius-lg) border p-3" style={{ background: app["--gryt-bg"], borderColor: app["--gryt-border"] }}>
      <div className="flex h-[380px] flex-col overflow-hidden rounded-2xl" style={{ background: chat }}>
        <div className="flex h-11 shrink-0 items-center gap-2 px-3 text-sm font-bold" style={{ color: app["--gryt-text"] }}>
          <Avatar size="small" className="h-6 w-6 text-[11px]" fallback={peerName[0]} />
          {peerName}
        </div>
        <div className="flex flex-1 flex-col justify-end gap-1.5 px-3 py-2.5" style={{ background: layer?.image ? `${layer.image} center / 100% 100% no-repeat` : undefined }}>
          {bubble("are we still on for tonight?", false)}
          {bubble("yes! 8 at the usual place", true)}
          {bare("Today", "center")}
          {bare("You changed the theme", "flex-start")}
          {bubble("ooh, nice", false)}
        </div>
        <div className="shrink-0 px-3 pb-3">
          <div className="flex h-9 items-center rounded-full border px-3.5 text-[13px]" style={{ background: app["--gryt-bg"], borderColor: app["--gryt-border"], color: app["--gryt-muted"] }}>Message {peerName}</div>
        </div>
      </div>
      <span className="text-[11px] font-bold tracking-[.06em] uppercase" style={{ color: app["--gryt-muted"] }}>In the list</span>
      <div className="flex h-10 items-center gap-2.5 rounded-full px-2 text-sm font-semibold" style={{ background: accent, color: dmThemeText({ kind: "solid", color: accent }) }}>
        <Avatar size="small" className="h-[26px] w-[26px] text-[11px]" fallback={peerName[0]} />
        {peerName}
      </div>
    </div>
  );
}

/**
 * Custom, laid out like Edit my card. No Save: the DM wears every readable change as it's made,
 * and the sheet sends it when it closes. Bubbles text can't read on are held back until fixed.
 */
export function DmThemeEditor({ start, peerName, onChange, onClose }: {
  start: DmTheme | null;
  peerName: string;
  onChange: (theme: DmTheme) => void;
  onClose: () => void;
}) {
  const { resolvedAppearance: mode } = useTheme();
  const [pane, setPane] = useState("colour");
  const [stage, setStage] = useState<DmThemeMode>(mode);
  const [draft, setDraft] = useState(() => draftOf(start, mode));
  const [shown, setShown] = useState<DmTheme | null>(() => themeOf(draftOf(start, mode), mode));
  const assets = usePatternAssets(draft.style, NO_OWL);

  const change = (over: Partial<Draft>) => {
    const next = { ...draft, ...over };
    setDraft(next);
    const theme = themeOf(next, mode);
    if (!theme) return;
    setShown(theme);
    onChange(theme);
  };
  const changeStyle = (over: Partial<CardStyle>) => change({ style: { ...draft.style, ...over } });

  const stops = draft.sent === "solid" ? [draft.a] : [draft.a, draft.b];
  const ink = dmThemeText(fillOf(draft.sent, draft.a, draft.b));
  const failing = stops.some((c) => contrastRatio(c, ink) < 4.5);
  const fix = (toWhite: boolean) => {
    const [a, b = a] = stops.map((c) => shade(c, toWhite));
    return { a, b, paint: paint(fillOf(draft.sent, a, b)) };
  };

  const stageApp = createGrytTheme({ appearance: stage, color: shown ? dmThemeTokens(shown, stage) : undefined }) as Record<string, string>;
  const layer = useMemo(
    () => (shown?.pattern ? dmPatternLayer(shown.pattern, stageApp["--gryt-neutral-3"], stageApp["--gryt-muted"], stage, assets) : null),
    [shown, stage, assets, stageApp],
  );
  const noRoom = !!layer && layer.alpha === 0;
  const roomier = () => {
    const toward = stage === "dark" ? "#000000" : "#ffffff";
    const step = (c: string) => mix(c, toward, 0.15);
    change(draft.bg === "none" ? { bg: "solid", bg1: step(stageApp["--gryt-neutral-3"]) } : { bg1: step(draft.bg1), bg2: step(draft.bg2) });
  };

  const colour = (
    <>
      <Group title="Your bubbles">
        <Segments label="Your bubbles" value={draft.sent} options={[["solid", "Solid"], ["gradient", "Gradient"]]} onChange={(sent) => change({ sent })} />
        <div className="flex gap-2.5">
          <Well label="First colour" value={draft.a} warn={failing && contrastRatio(draft.a, ink) < 4.5} onChange={(a) => change({ a })} />
          {draft.sent === "gradient" && <Well label="Second colour" value={draft.b} warn={failing && contrastRatio(draft.b, ink) < 4.5} onChange={(b) => change({ b })} />}
        </div>
        {failing && (
          <div role="alert" className="flex max-w-[420px] flex-col gap-2.5 rounded-(--gryt-radius-md) border p-3" style={{ borderColor: "var(--gryt-warning-7)", background: "var(--gryt-warning-3)" }}>
            <div className="flex gap-2 text-[13px] leading-[1.4]">
              <Warning weight="fill" size={16} className="mt-px shrink-0" style={{ color: "var(--gryt-warning)" }} />
              <span>Text is hard to read on this. Pick one to fix it.</span>
            </div>
            <div className="flex gap-2">
              {[true, false].map((toWhite) => {
                const f = fix(toWhite);
                return (
                  <button
                    key={String(toWhite)}
                    type="button"
                    aria-label={toWhite ? "Use darker colours with white text" : "Use lighter colours with black text"}
                    onClick={() => change({ a: f.a, b: f.b })}
                    className="h-9 flex-1 cursor-pointer rounded-full border-0 text-[13px] font-semibold active:scale-[.97]"
                    style={{ background: f.paint, color: toWhite ? "#ffffff" : "#000000" }}
                  >
                    Aa
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Group>
      <Group title="Background">
        <Segments label="Background" value={draft.bg} options={[["none", "Yours"], ["solid", "Solid"], ["gradient", "Gradient"]]} onChange={(bg) => change({ bg })} />
        {draft.bg !== "none" && (
          <div className="flex gap-2.5">
            <Well label="Background colour" value={draft.bg1} onChange={(bg1) => change({ bg1 })} />
            {draft.bg === "gradient" && <Well label="Second background colour" value={draft.bg2} onChange={(bg2) => change({ bg2 })} />}
          </div>
        )}
      </Group>
    </>
  );

  const pattern = (
    <>
      <Group title="Pattern">
        <PatternPicker style={draft.style} owlHex={stageApp["--gryt-accent-9"]} nickname="" worn={null} seed={0} appearance={stage} emojiGroups={[]} onPick={changeStyle} ids={PATTERN_IDS} />
      </Group>
      {isTunable(draft.style.pattern) && layer && (
        <Group title="Customise pattern">
          <PatternTuning
            style={draft.style}
            effectiveInk={layer.ink}
            effectiveAlpha={layer.alpha}
            emojiGroups={[]}
            onChange={changeStyle}
            heldNote={(strength) => `Held at ${strength}% so small text stays readable.`}
            ownInk={"Use the theme’s own"}
          />
          {noRoom && (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs text-gryt-muted">The pattern would make small text hard to read on this background.</span>
              <Button size="small" tone="neutral" onClick={roomier}>Darken the background</Button>
            </div>
          )}
        </Group>
      )}
    </>
  );

  const surprise = () => change({
    sent: "gradient", a: any(SURPRISE_FROM), b: any(SURPRISE_TO),
    style: { ...draft.style, pattern: any(DM_THEME_PATTERN_IDS.filter((id) => id !== "icon" && id !== "emoji")), pRotate: Math.floor(Math.random() * 4) * 15 },
  });

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop />
        <Dialog.Popup className="flex h-[min(46rem,calc(100dvh-2rem))] w-[64rem] max-w-[calc(100vw-2rem)] flex-col overflow-x-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gryt-border px-4 py-3">
            <Dialog.Title className="text-lg">Custom theme</Dialog.Title>
            <Dialog.Close render={<Button size="small" tone="neutral" />}>Close</Dialog.Close>
          </div>
          <div className="@container flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="flex min-h-0 flex-1 @max-3xl:flex-col">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 pt-3">
                  <Tabs value={pane} onValueChange={(v) => setPane(String(v))}>
                    <Tabs.List aria-label="What to change">
                      <Tabs.Tab value="colour"><Palette weight="fill" size={16} /><span>Colour</span></Tabs.Tab>
                      <Tabs.Tab value="pattern"><SquaresFour weight="fill" size={16} /><span>Pattern</span></Tabs.Tab>
                      <Tabs.Indicator />
                    </Tabs.List>
                  </Tabs>
                  <Button size="small" tone="neutral" onClick={surprise}>
                    <Shuffle weight="bold" size={14} />
                    Surprise me
                  </Button>
                </div>
                <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-6 overflow-y-auto p-4">{pane === "colour" ? colour : pattern}</div>
              </div>
              <figure className="m-0 flex shrink-0 flex-col gap-3 border-gryt-border bg-gryt-surface p-4 @max-3xl:border-t @3xl:w-[24rem] @3xl:border-l">
                <ToggleGroup value={[stage]} onValueChange={(v) => setStage(v[0] === "light" || v[0] === "dark" ? v[0] : stage)} aria-label="Preview on" className="self-start">
                  <Toggle value="light" size="small">Light app</Toggle>
                  <Toggle value="dark" size="small">Dark app</Toggle>
                </ToggleGroup>
                <Preview theme={shown} mode={stage} peerName={peerName} assets={assets} />
              </figure>
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
