import { type DmThemeFill, dmThemeLook, type DmThemeMode, dmThemeText, dmThemeTokens, parseDmTheme } from "@gryt/core";
import { createGrytTheme } from "@gryt/ui";

const paint = (fill: DmThemeFill) => (fill.kind === "solid" ? fill.color : `linear-gradient(135deg, ${fill.from}, ${fill.to})`);

/* The app variables a DM's theme moves: whatever @gryt/theme derives from DM_THEME_TOKENS and nothing else.
   !important, so it sits over the app theme's inline variables and leaves them untouched underneath. */
export function dmThemeCss(conversation: object | undefined, mode: DmThemeMode): string | null {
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
  return `:root[data-dm-theme] { ${Object.entries(vars).map(([name, value]) => `${name}: ${value} !important;`).join(" ")} }`;
}
