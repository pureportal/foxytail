import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import {
  accentText,
  defaultTheme,
  parseTheme,
  serializeTheme,
  themeMetrics,
  themeStorageKey,
  type Theme,
} from "@foxytail/design";
import { MotionConfig } from "motion/react";
import { themeSurfaces } from "./surfaces";

type ThemeContextValue = { theme: Theme; error: string; update: (theme: Theme) => boolean };
const ThemeContext = createContext<ThemeContextValue | null>(null);

function readTheme() {
  try {
    const saved = localStorage.getItem(themeStorageKey);
    return { theme: saved ? parseTheme(saved) : defaultTheme, error: "" };
  } catch {
    return {
      theme: defaultTheme,
      error: "Appearance could not be restored. Choose a theme to save it again.",
    };
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(readTheme);
  const { theme } = state;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const metrics = themeMetrics(theme);
    const colors = theme.colors;
    const variables = {
      ...themeSurfaces(colors),
      background: colors.background,
      surface: colors.surface,
      "surface-raised": colors.raised,
      text: colors.text,
      muted: colors.muted,
      "color-accent": colors.accent,
      "on-accent": accentText(colors.accent),
      "accent-icon-filter":
        accentText(colors.accent) === "#ffffff" ? "brightness(0) invert(1)" : "brightness(0)",
      "border-strong": colors.border,
      danger: colors.danger,
      success: colors.success,
      warning: colors.warning,
      radius: `${metrics.radius}px`,
      "panel-radius": `${metrics.panelRadius}px`,
      "layout-gap": `${metrics.gap}px`,
      "panel-padding": `${metrics.padding}px`,
      "poster-width": `${metrics.posterWidth}px`,
      "control-height": `${metrics.controlHeight}px`,
    };
    for (const [key, value] of Object.entries(variables)) root.style.setProperty(`--${key}`, value);
    root.style.colorScheme = theme.mode;
    root.dataset.theme = theme.mode;
    root.dataset.navigation = theme.layout.navigation;
    root.dataset.density = theme.layout.density;
    root.dataset.motion = theme.layout.motion;
    root.dataset.backdrops = String(theme.layout.backdrops);
  }, [theme]);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === themeStorageKey || event.key === null) setState(readTheme());
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  function update(next: Theme) {
    try {
      const serialized = serializeTheme(next);
      localStorage.setItem(themeStorageKey, serialized);
      setState({ theme: parseTheme(serialized), error: "" });
      return true;
    } catch (error) {
      setState((current) => ({
        ...current,
        error:
          error instanceof DOMException
            ? "Appearance could not be saved. Allow browser storage and try again."
            : error instanceof Error
              ? error.message
              : "Appearance could not be saved. Try again.",
      }));
      return false;
    }
  }
  return (
    <ThemeContext value={{ ...state, update }}>
      <MotionConfig reducedMotion={theme.layout.motion === "reduced" ? "always" : "user"}>
        {children}
      </MotionConfig>
    </ThemeContext>
  );
}

export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("ThemeProvider is required.");
  return theme;
}
