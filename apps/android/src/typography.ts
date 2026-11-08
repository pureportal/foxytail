import { Platform, type TextStyle } from "react-native";

export const fontFamily = "Inter";

const tv = Platform.isTV;

export const textStyles = {
  body: { fontSize: tv ? 15 : 16, lineHeight: tv ? 22 : 24 },
  small: { fontSize: tv ? 13 : 14, lineHeight: tv ? 18 : 20 },
  label: { fontSize: tv ? 14 : 15, lineHeight: tv ? 20 : 22, fontWeight: "600" },
  section: { fontSize: 19, lineHeight: tv ? 25 : 26, fontWeight: "700", letterSpacing: -0.35 },
  title: {
    fontSize: tv ? 34 : 30,
    lineHeight: tv ? 40 : 36,
    fontWeight: "700",
    letterSpacing: -1.2,
  },
  display: {
    fontSize: tv ? 42 : 32,
    lineHeight: tv ? 48 : 38,
    fontWeight: "800",
    letterSpacing: tv ? -1.6 : -1.2,
  },
} as const satisfies Record<string, TextStyle>;
