import { DM_THEME_PRESETS, type DmTheme, type DmThemeLook, dmThemeLook as lookOf, type DmThemeMode, dmThemeOfPreset, type DmThemePattern, dmThemePatternInk } from "@gryt/core";
import { createGrytTheme, usePatternAssets } from "@gryt/ui";
import { patternLayers } from "@gryt/ui/card-core";
import { ArrowLeft, Check, Plus } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useTheme } from "@/common";

import { cardStyleOf, paint } from "../utils/dmThemeOverride";
import { DmThemeEditor } from "./DmThemeEditor";

const COLLECTIONS = ["Gryt", "Owl", "Midnight", "Winter", "Spring", "Summer", "Autumn", "Nature", "Pastel", "Brands"];
const NO_OWL = { nickname: "" };
const key = (theme: DmTheme | null) => JSON.stringify(theme);

/** The look the app has with no DM theme, in Default's tile. */
function appLook(mode: DmThemeMode): { look: DmThemeLook; bg: string } {
  const app = createGrytTheme({ appearance: mode }) as Record<string, string>;
  return { look: { sent: { kind: "solid", color: app["--gryt-accent-4"] }, received: app["--gryt-neutral-4"], background: { kind: "none" } }, bg: app["--gryt-bg"] };
}

function ThemeTile({ name, look, pattern, on, mode, onPick }: {
  name: string;
  look: DmThemeLook | null;
  pattern?: DmThemePattern;
  on: boolean;
  mode: DmThemeMode;
  onPick: () => void;
}) {
  const style = useMemo(() => cardStyleOf(pattern), [pattern]);
  const assets = usePatternAssets(style, NO_OWL);
  const app = appLook(mode);
  const layer = pattern && patternLayers(pattern.id, {
    ink: dmThemePatternInk(pattern, mode), alpha: Math.max(0.3, (pattern.opacity ?? 28) / 100), scale: 0.6, rotate: 0, fade: "none", seed: 0, ...assets,
  }, { owl: "#000000", accent: "#000000", surface: app.bg }).image;
  const ground = look && look.background.kind !== "none" ? paint(look.background) : app.bg;
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={name} onClick={onPick} className="flex min-w-0 cursor-pointer flex-col items-stretch gap-1.5 border-0 bg-transparent p-0 text-gryt-text">
      <span
        className="relative flex h-[58px] flex-col justify-center gap-1 px-2 transition-transform duration-150 hover:-translate-y-0.5"
        style={{
          borderRadius: 12,
          background: [layer, ground].filter(Boolean).join(", "),
          border: look ? "1px solid var(--gryt-border)" : "1px dashed var(--gryt-muted)",
          boxShadow: on ? "0 0 0 2px var(--gryt-neutral-2), 0 0 0 4px var(--gryt-text)" : undefined,
        }}
      >
        {look ? (
          <>
            <span className="h-3 w-[46%] self-start rounded-md" style={{ background: look.received }} />
            <span className="h-3 w-[56%] self-end rounded-md" style={{ background: paint(look.sent) }} />
            <span className="h-3 w-[36%] self-end rounded-md" style={{ background: paint(look.sent) }} />
          </>
        ) : (
          <Plus weight="bold" size={20} className="self-center text-gryt-muted" />
        )}
        {on && (
          <span className="absolute top-[5px] right-[5px] flex h-[18px] w-[18px] items-center justify-center rounded-full bg-gryt-text text-gryt-bg">
            <Check weight="bold" size={11} />
          </span>
        )}
      </span>
      <span className={`truncate text-center text-xs ${on ? "font-bold" : ""}`}>{name}</span>
    </button>
  );
}

function Section({ kicker, title, children }: { kicker?: string; title?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {kicker && <span className="border-t border-gryt-border pt-1.5 text-[11px] font-bold tracking-[.06em] text-gryt-muted uppercase">{kicker}</span>}
      {title && <span className="text-[13px] font-bold text-gryt-muted">{title}</span>}
      <div className="grid grid-cols-4 gap-x-2 gap-y-2.5">{children}</div>
    </div>
  );
}

/**
 * Every theme, picked live: the whole app wears it while this is open. Closing it sends
 * the last pick once, so the chat gets one "changed the theme" line per visit.
 */
export function DmThemeSheet({ theme, peerName, onPreview, onSend, onBack }: {
  theme: DmTheme | null;
  peerName: string;
  onPreview: (theme: DmTheme | null) => void;
  onSend: (theme: DmTheme | null) => void;
  onBack: () => void;
}) {
  const { resolvedAppearance: mode } = useTheme();
  const [editing, setEditing] = useState(false);
  const [custom, setCustom] = useState<DmTheme | null>(theme?.id === "custom" ? theme : null);
  const opened = useRef(key(theme));
  const latest = useRef(theme);
  const send = useRef(onSend);
  useEffect(() => {
    send.current = onSend;
  });
  useEffect(() => () => {
    if (key(latest.current) !== opened.current) send.current(latest.current);
  }, []);

  const pick = (next: DmTheme | null) => {
    latest.current = next;
    if (next?.id === "custom") setCustom(next);
    onPreview(next);
  };
  const presets = (group: string, collection?: string) =>
    DM_THEME_PRESETS.filter((p) => p.group === group && (collection === undefined || p.collection === collection)).map((p) => (
      <ThemeTile key={p.id} name={p.name} look={p[mode]} pattern={p.pattern} on={theme?.id === p.id} mode={mode} onPick={() => pick(dmThemeOfPreset(p))} />
    ));
  const collections = COLLECTIONS.filter((c) => DM_THEME_PRESETS.some((p) => p.collection === c));

  return (
    <>
      <div className="flex items-center gap-2 px-1.5 pt-1.5 pb-0.5">
        <button type="button" aria-label="Back" onClick={onBack} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-0 bg-gryt-surface-raised text-gryt-text hover:brightness-110">
          <ArrowLeft weight="bold" size={16} />
        </button>
        <h2 className="m-0 text-base font-bold">Theme</h2>
      </div>
      <div role="radiogroup" aria-label="Theme" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1.5 pt-1 pb-2">
        <Section>
          <ThemeTile name="Default" look={appLook(mode).look} on={!theme} mode={mode} onPick={() => pick(null)} />
          <ThemeTile name="Custom" look={custom && lookOf(custom, mode)} pattern={custom?.pattern} on={theme?.id === "custom"} mode={mode} onPick={() => setEditing(true)} />
        </Section>
        <Section title="Colours">{presets("colours")}</Section>
        <Section title="Patterns">{presets("patterns")}</Section>
        {collections.map((c, i) => (
          <Section key={c} kicker={i === 0 ? "App themes" : undefined} title={c}>{presets("app", c)}</Section>
        ))}
      </div>
      {editing && <DmThemeEditor start={custom ?? theme} peerName={peerName} onChange={pick} onClose={() => setEditing(false)} />}
    </>
  );
}
