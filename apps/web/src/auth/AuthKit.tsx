import type { ReactNode } from "react";
import { AuthThemeProvider, createAuthClient, type LegalLinks } from "@pureportal/auth-react";
import "@pureportal/auth-react/styles.css";
import { themeMetrics } from "@foxytail/design";
import { useTheme } from "../theme/ThemeProvider";
import "./auth.css";

const client = createAuthClient({ locale: "en" });

export const legal: LegalLinks = { terms: "", privacy: "" };

export function AuthKit({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  const tokens = {
    accent: theme.colors.accent,
    foreground: theme.colors.text,
    background: theme.colors.background,
    radius: `${themeMetrics(theme).radius}px`,
  };
  return (
    <AuthThemeProvider client={client} locale="en" mode={theme.mode} light={tokens} dark={tokens}>
      {children}
    </AuthThemeProvider>
  );
}
