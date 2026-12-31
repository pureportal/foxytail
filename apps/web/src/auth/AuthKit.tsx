import type { ReactNode } from "react";
import { AuthThemeProvider, createAuthClient, type Locale } from "@pureportal/auth-react";
import "@pureportal/auth-react/styles.css";
import { themeMetrics } from "@foxytail/design";
import { useTheme } from "../theme/ThemeProvider";
import "./auth.css";

export const privacyDetails = {
  en: "We store your profiles, watch history, favorites, playlists, requests and the devices you sign in with. The administrators of this server can see them. If you connect YouTube, we exchange data with Google.",
  de: "Wir speichern deine Profile, deinen Wiedergabeverlauf, Favoriten, Playlists, Anfragen und die Geräte, mit denen du dich anmeldest. Die Administratoren dieses Servers können sie sehen. Wenn du YouTube verbindest, tauschen wir Daten mit Google aus.",
};

export const authClient = createAuthClient();

export function AuthKit({ children, locale }: { children: ReactNode; locale?: Locale }) {
  const { theme } = useTheme();
  const tokens = {
    accent: theme.colors.accent,
    foreground: theme.colors.text,
    background: theme.colors.background,
    radius: `${themeMetrics(theme).radius}px`,
    fontFamily: "var(--font-sans)",
  };
  return (
    <AuthThemeProvider
      client={authClient}
      locale={locale}
      mode={theme.mode}
      light={tokens}
      dark={tokens}
    >
      {children}
    </AuthThemeProvider>
  );
}
