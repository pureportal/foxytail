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
import Media from "./specs/NativeMedia";

type ThemeContextValue = {
  theme: Theme;
  pending: boolean;
  error: string;
  update: (theme: Theme | ((current: Theme) => Theme)) => Promise<boolean>;
};
const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(defaultTheme);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const savedTheme = useRef(defaultTheme);
  const saves = useRef(Promise.resolve(true));
  const pendingSaves = useRef(0);
  useEffect(() => {
    let disposed = false;
    void Media.readTheme()
      .then((saved) => {
        if (!disposed && saved) {
          savedTheme.current = parseTheme(saved);
          setTheme(savedTheme.current);
        }
      })
      .catch(() => {
        if (!disposed)
          setError("Appearance could not be restored. Choose a theme to save it again.");
      })
      .finally(() => {
        if (!disposed) setReady(true);
      });
    return () => {
      disposed = true;
    };
  }, []);
  const update = useCallback((change: Theme | ((current: Theme) => Theme)) => {
    pendingSaves.current++;
    setPending(true);
    const save = saves.current.then(async () => {
      try {
        const next = typeof change === "function" ? change(savedTheme.current) : change;
        const serialized = serializeTheme(next);
        await Media.writeTheme(serialized);
        savedTheme.current = parseTheme(serialized);
        setTheme(savedTheme.current);
        setError("");
        return true;
      } catch (error) {
        setError(
          error instanceof Error ? error.message : "Appearance could not be saved. Try again.",
        );
        return false;
      } finally {
        pendingSaves.current--;
        setPending(pendingSaves.current > 0);
      }
    });
    saves.current = save;
    return save;
  }, []);
  const value = useMemo(() => ({ theme, pending, error, update }), [theme, pending, error, update]);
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
