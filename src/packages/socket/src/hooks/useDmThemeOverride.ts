import { parseDmTheme } from "@gryt/core";
import { usePatternAssets } from "@gryt/ui";
import { useEffect, useMemo } from "react";

import { useTheme } from "@/common";
import { useSettings } from "@/settings";

import { pushTitlebarOverlay } from "../../../../lib/titlebarOverlay";
import { cardStyleOf, dmThemeCss } from "../utils/dmThemeOverride";

const NO_OWL = { nickname: "" };

/** While a themed DM is open the whole app wears its theme, in the app's light or dark mode. Leaving takes it off. */
export function useDmThemeOverride(conversation: object | undefined): void {
  const { resolvedAppearance } = useTheme();
  const { showDmThemes } = useSettings();
  const patternKey = JSON.stringify(parseDmTheme(conversation && "theme" in conversation ? conversation.theme : null)?.pattern ?? null);
  const style = useMemo(() => cardStyleOf(JSON.parse(patternKey) ?? undefined), [patternKey]);
  const { tile, mark } = usePatternAssets(style, NO_OWL);
  const css = useMemo(
    () => (showDmThemes ? dmThemeCss(conversation, resolvedAppearance, { tile, mark }) : null),
    [conversation, resolvedAppearance, showDmThemes, tile, mark],
  );
  useEffect(() => {
    if (!css) return;
    const root = document.documentElement;
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    root.dataset.dmTheme = "";
    pushTitlebarOverlay();
    return () => {
      style.remove();
      delete root.dataset.dmTheme;
      pushTitlebarOverlay();
    };
  }, [css]);
}
