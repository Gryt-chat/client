import { useEffect, useMemo } from "react";

import { useTheme } from "@/common";

import { pushTitlebarOverlay } from "../../../../lib/titlebarOverlay";
import { dmThemeCss } from "../utils/dmThemeOverride";

/** While a themed DM is open the whole app wears its theme, in the app's light or dark mode. Leaving takes it off. */
export function useDmThemeOverride(conversation: object | undefined): void {
  const { resolvedAppearance } = useTheme();
  const css = useMemo(() => dmThemeCss(conversation, resolvedAppearance), [conversation, resolvedAppearance]);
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
