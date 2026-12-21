import { type DmTheme, dmThemeBackdrop, type DmThemeFill, dmThemeLook, type DmThemeMode, type DmThemePattern, dmThemePatternAlpha, dmThemePatternInk, dmThemePreset, dmThemeText, dmThemeTokens, parseDmTheme } from "@gryt/core";
import { createGrytTheme } from "@gryt/ui";
import { type CardStyle, DEFAULT_CARD_STYLE, type PatternDraw, patternLayers } from "@gryt/ui/card-core";

export const paint = (fill: DmThemeFill) => (fill.kind === "solid" ? fill.color : `linear-gradient(135deg, ${fill.from}, ${fill.to})`);

/** What the Theme row and the sheet call a theme. */
export const dmThemeName = (theme: DmTheme | null) => (theme ? (dmThemePreset(theme.id)?.name ?? "Custom") : "Default");

/** The card's own strength, for a pattern stored without one. */
export const DM_PATTERN_OPACITY = 28;

export type DmPatternAssets = Pick<PatternDraw, "tile" | "mark">;

const rgba = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, ${a})`;

/** The pattern over `surface`, held to the strength where bare muted text on its pill still reads. */
export function dmPatternLayer(pattern: DmThemePattern, surface: string, muted: string, mode: DmThemeMode, assets: DmPatternAssets) {
  const ink = dmThemePatternInk(pattern, mode);
  const alpha = dmThemePatternAlpha(surface, ink, muted, mode, (pattern.opacity ?? DM_PATTERN_OPACITY) / 100);
  const { image } = patternLayers(pattern.id, {
    ink, alpha, seed: pattern.seed ?? 0,
    scale: (pattern.scale ?? 100) / 100, rotate: pattern.rotate ?? 0, fade: pattern.fade ?? "none",
    stroke: pattern.stroke === undefined ? undefined : pattern.stroke / 100, ...assets,
  }, { owl: ink, accent: ink, surface });
  const pill = dmThemeBackdrop(surface, mode);
  return { image, ink, alpha, backdrop: rgba(pill.color, pill.alpha) };
}

/* The app variables a DM's theme moves: whatever @gryt/theme derives from DM_THEME_TOKENS and nothing else.
   !important, so it sits over the app theme's inline variables and leaves them untouched underneath. */
export function dmThemeCss(conversation: object | undefined, mode: DmThemeMode, assets: DmPatternAssets = {}): string | null {
  const theme = parseDmTheme(conversation && "theme" in conversation ? conversation.theme : null);
  if (!theme) return null;
  const look = dmThemeLook(theme, mode);
  const base = createGrytTheme({ appearance: mode }) as Record<string, string>;
  const themed = createGrytTheme({ appearance: mode, color: dmThemeTokens(theme, mode) }) as Record<string, string>;
  const vars = {
    ...Object.fromEntries(Object.entries(themed).filter(([name, value]) => base[name] !== value)),
    "--dm-sent": paint(look.sent),
    "--dm-sent-ink": dmThemeText(look.sent),
    "--dm-received": look.received,
    "--dm-received-ink": dmThemeText({ kind: "solid", color: look.received }),
  };
  const rules = [`:root[data-dm-theme] { ${Object.entries(vars).map(([name, value]) => `${name}: ${value} !important;`).join(" ")} }`];
  // Measured on neutral-3, the chat panel's own colour.
  const layer = theme.pattern && dmPatternLayer(theme.pattern, themed["--gryt-neutral-3"], themed["--gryt-muted"], mode, assets);
  if (layer?.image) {
    rules.push(
      `:root[data-dm-theme] .chat-scroll-container { background: ${layer.image} center / 100% 100% no-repeat; }`,
      `:root[data-dm-theme] .gryt-on-pattern { background: ${layer.backdrop}; border-radius: 999px; padding: 2px 10px; width: fit-content; }`,
    );
  }
  return rules.join("\n");
}

/** A DM pattern as the card editor's style, which has the same fields with a `p` in front. */
export function cardStyleOf(p: DmThemePattern | undefined): CardStyle {
  return {
    ...DEFAULT_CARD_STYLE, pattern: p?.id ?? "none", pScale: p?.scale ?? 100, pRotate: p?.rotate ?? 0, pFade: p?.fade ?? "none",
    pOpacity: p?.opacity, pInk: p?.ink, pStroke: p?.stroke, pSeed: p?.seed, pIcon: p?.icon, pEmoji: p?.emoji && `unicode:${p.emoji}`,
  };
}

/** Back the other way, leaving out what's at its default. A server's own emoji means nothing in a DM, so it's dropped. */
export function patternOf(s: CardStyle): DmThemePattern | undefined {
  if (s.pattern === "none") return undefined;
  const fields: Partial<DmThemePattern> = {
    scale: s.pScale === 100 ? undefined : s.pScale, rotate: s.pRotate || undefined, opacity: s.pOpacity,
    fade: s.pFade === "none" ? undefined : s.pFade, ink: s.pInk, stroke: s.pStroke, seed: s.pSeed, icon: s.pIcon,
    emoji: s.pEmoji?.startsWith("unicode:") ? s.pEmoji.slice(8) : undefined,
  };
  return { id: s.pattern, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) };
}
