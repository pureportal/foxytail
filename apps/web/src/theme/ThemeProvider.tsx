import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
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
  themeSurfaces,
  type Theme,
} from "@foxytail/design";
import { appearanceSaver, loadAppearance, message } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { LazyMotion, MotionConfig } from "motion/react";

const loadMotionFeatures = () => import("./motionFeatures").then((features) => features.default);

const settledProfileKey = `${themeStorageKey}.profile`;

const serifStack = '"Iowan Old Style", "Palatino Linotype", Georgia, "Times New Roman", serif';

type ThemeContextValue = {
  theme: Theme;
  error: string;
  settledProfile: string | null;
  update: (theme: Theme) => boolean;
  attach: (api: Api, profile: string) => () => void;
};
const ThemeContext = createContext<ThemeContextValue | null>(null);

function cachedTheme() {
  const saved = localStorage.getItem(themeStorageKey);
  if (!saved) return defaultTheme;
  try {
    return parseTheme(saved);
  } catch {
    return defaultTheme;
  }
}

function cache(theme: Theme) {
  localStorage.setItem(themeStorageKey, serializeTheme(theme));
}

export function applyTheme(root: HTMLElement, theme: Theme) {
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
  if (theme.typography.family === "serif") root.style.setProperty("--font-sans", serifStack);
  else root.style.removeProperty("--font-sans");
  root.style.colorScheme = theme.mode;
  root.dataset.theme = theme.mode;
  root.dataset.navigation = theme.layout.navigation;
  root.dataset.motion = theme.layout.motion;
  root.dataset.backdrops = String(theme.layout.backdrops);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(cachedTheme);
  const [settledProfile, setSettledProfile] = useState(() =>
    localStorage.getItem(settledProfileKey),
  );
  const [error, setError] = useState("");
  const saver = useRef<ReturnType<typeof appearanceSaver> | null>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    applyTheme(root, theme);
    root.style.fontSize = `${theme.typography.scale}%`;
  }, [theme]);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === themeStorageKey || event.key === null) setTheme(cachedTheme());
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  const attach = useCallback((api: Api, profile: string) => {
    let active = true;
    const current = appearanceSaver(api, (failure) => {
      if (active) setError(message(failure));
    });
    saver.current = current;
    void loadAppearance(api)
      .then((saved) => {
        if (!active) return;
        const next = saved ?? defaultTheme;
        cache(next);
        localStorage.setItem(settledProfileKey, profile);
        setTheme(next);
        setError("");
      })
      .catch((failure: unknown) => {
        if (active) setError(message(failure));
      })
      .finally(() => {
        if (active) setSettledProfile(profile);
      });
    return () => {
      active = false;
      if (saver.current === current) saver.current = null;
      void current.flush();
    };
  }, []);
  const update = useCallback((next: Theme) => {
    try {
      const parsed = parseTheme(serializeTheme(next));
      cache(parsed);
      setTheme(parsed);
      setError("");
      saver.current?.save(parsed);
      return true;
    } catch (failure) {
      setError(
        failure instanceof DOMException
          ? "Appearance could not be saved. Allow browser storage and try again."
          : failure instanceof Error
            ? failure.message
            : "Appearance could not be saved. Try again.",
      );
      return false;
    }
  }, []);
  return (
    <ThemeContext value={{ theme, error, settledProfile, update, attach }}>
      <MotionConfig reducedMotion={theme.layout.motion === "reduced" ? "always" : "user"}>
        <LazyMotion features={loadMotionFeatures}>{children}</LazyMotion>
      </MotionConfig>
    </ThemeContext>
  );
}

export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("ThemeProvider is required.");
  return theme;
}

export function useProfileAppearance(api: Api | null, profile: string | null) {
  const { attach, settledProfile } = useTheme();
  useEffect(() => {
    if (!api || !profile) return;
    return attach(api, profile);
  }, [api, profile, attach]);
  return profile === null || settledProfile === profile;
}
