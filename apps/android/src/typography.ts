import { Platform, type TextStyle } from "react-native";
import type { Theme } from "@foxytail/design";

export const fontFamily = "Inter";

const tv = Platform.isTV;

export const textStyles = {
  body: { fontSize: tv ? 13 : 16, lineHeight: tv ? 19 : 24 },
  small: { fontSize: tv ? 11 : 14, lineHeight: tv ? 16 : 20 },
  label: { fontSize: tv ? 12 : 15, lineHeight: tv ? 17 : 22, fontWeight: "600" },
  section: {
    fontSize: tv ? 16 : 19,
    lineHeight: tv ? 21 : 26,
    fontWeight: "700",
    letterSpacing: -0.35,
  },
  title: {
    fontSize: tv ? 20 : 22,
    lineHeight: tv ? 25 : 28,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  display: {
    fontSize: 32,
    lineHeight: tv ? 37 : 38,
    fontWeight: "800",
    letterSpacing: tv ? -1.6 : -1.2,
  },
} as const satisfies Record<string, TextStyle>;

export function themeText(theme: Theme, style: { fontSize?: number; lineHeight?: number }) {
  const scale = theme.typography.scale / 100;
  return {
    ...(theme.typography.family === "serif" ? { fontFamily: "serif" } : {}),
    ...(style.fontSize && scale !== 1 ? { fontSize: style.fontSize * scale } : {}),
    ...(style.lineHeight && scale !== 1 ? { lineHeight: style.lineHeight * scale } : {}),
  };
}
