import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { readThemeMode, writeThemeMode, type ThemeMode } from "../utils/theme";

/**
 * The light/dark choice, mirrored onto the shadow host's `data-theme`.
 *
 * That attribute is the single switch for the whole overlay: the CSS-variable
 * design tokens key off `:host([data-theme=…])`, and both bundles (embed and the
 * lazy Excalidraw one) render into the same shadow root, so setting it here
 * re-skins the panel and the drawing toolbar together.
 */
export function useThemeMode(
  shadowRoot: ShadowRoot,
): [ThemeMode, Dispatch<SetStateAction<ThemeMode>>] {
  const [mode, setMode] = useState<ThemeMode>(readThemeMode);

  useEffect(() => {
    shadowRoot.host.setAttribute("data-theme", mode);
    writeThemeMode(mode);
  }, [mode, shadowRoot]);

  return [mode, setMode];
}
