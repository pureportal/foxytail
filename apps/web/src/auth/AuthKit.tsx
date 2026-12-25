import type { ReactNode } from "react";
import { AuthThemeProvider, createAuthClient } from "@pureportal/auth-react";
import "@pureportal/auth-react/styles.css";
import { themeMetrics } from "@foxytail/design";
import { useTheme } from "../theme/ThemeProvider";
import "./auth.css";

export const privacyDetails =
  "We store your profiles, watch history, favorites, playlists, requests and the devices you sign in with. The administrators of this server can see them. If you connect YouTube, we exchange data with Google.";

export const authClient = createAuthClient({ locale: "en" });

export function AuthKit({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  const tokens = {
    accent: theme.colors.accent,
    foreground: theme.colors.text,
    background: theme.colors.background,
    radius: `${themeMetrics(theme).radius}px`,
  };
  return (
    <AuthThemeProvider
      client={authClient}
      locale="en"
      mode={theme.mode}
      light={tokens}
      dark={tokens}
    >
      {children}
    </AuthThemeProvider>
  );
}
