import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ActivityIndicator, StatusBar, View } from "react-native";
import { defaultTheme, parseTheme, serializeTheme, type Theme } from "@foxytail/design";
import { appearanceSaver, loadAppearance, message } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import Media from "./specs/NativeMedia";

type ThemeContextValue = {
  theme: Theme;
  pending: boolean;
  error: string;
  update: (theme: Theme | ((current: Theme) => Theme)) => Promise<boolean>;
  attach: (api: Api) => () => void;
};
const ThemeContext = createContext<ThemeContextValue | null>(null);

function cachedTheme(saved: string | null) {
  if (!saved) return defaultTheme;
  try {
    return parseTheme(saved);
  } catch {
    return defaultTheme;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(defaultTheme);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const savedTheme = useRef(defaultTheme);
  const saves = useRef(Promise.resolve(true));
  const pendingSaves = useRef(0);
  const saver = useRef<ReturnType<typeof appearanceSaver> | null>(null);
  useEffect(() => {
    let disposed = false;
    void Media.readTheme()
      .then((saved) => {
        if (disposed) return;
        savedTheme.current = cachedTheme(saved);
        setTheme(savedTheme.current);
      })
      .catch((failure: unknown) => {
        if (!disposed) setError(message(failure));
      })
      .finally(() => {
        if (!disposed) setReady(true);
      });
    return () => {
      disposed = true;
    };
  }, []);
  const apply = useCallback(async (next: Theme) => {
    const serialized = serializeTheme(next);
    await Media.writeTheme(serialized);
    savedTheme.current = parseTheme(serialized);
    setTheme(savedTheme.current);
    return savedTheme.current;
  }, []);
  const update = useCallback(
    (change: Theme | ((current: Theme) => Theme)) => {
      pendingSaves.current++;
      setPending(true);
      const save = saves.current.then(async () => {
        try {
          const applied = await apply(
            typeof change === "function" ? change(savedTheme.current) : change,
          );
          saver.current?.save(applied);
          setError("");
          return true;
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : "Appearance could not be saved. Try again.",
          );
          return false;
        } finally {
          pendingSaves.current--;
          setPending(pendingSaves.current > 0);
        }
      });
      saves.current = save;
      return save;
    },
    [apply],
  );
  const attach = useCallback(
    (api: Api) => {
      let active = true;
      const current = appearanceSaver(api, (failure) => {
        if (active) setError(message(failure));
      });
      saver.current = current;
      void loadAppearance(api)
        .then(async (saved) => {
          if (!active) return;
          await apply(saved ?? defaultTheme);
          setError("");
        })
        .catch((failure: unknown) => {
          if (active) setError(message(failure));
        });
      return () => {
        active = false;
        if (saver.current === current) saver.current = null;
        void current.flush();
      };
    },
    [apply],
  );
  const value = useMemo(
    () => ({ theme, pending, error, update, attach }),
    [theme, pending, error, update, attach],
  );
  if (!ready)
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, justifyContent: "center" }}>
        <ActivityIndicator accessibilityLabel="Loading appearance" color={theme.colors.accent} />
      </View>
    );
  return (
    <ThemeContext value={value}>
      <StatusBar barStyle={theme.mode === "dark" ? "light-content" : "dark-content"} />
      {children}
    </ThemeContext>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("ThemeProvider is required.");
  return context;
}

export function useProfileAppearance(api: Api | null, profile: string | null) {
  const { attach } = useTheme();
  useEffect(() => {
    if (!api || !profile) return;
    return attach(api);
  }, [api, profile, attach]);
}
