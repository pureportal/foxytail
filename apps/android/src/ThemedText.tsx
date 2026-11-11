import { Text as NativeText, type TextProps, type TextStyle } from "react-native";
import type { Theme } from "@foxytail/design";
import { useTheme } from "./ThemeProvider";
import { fontFamily, textStyles } from "./typography";

const bases = new WeakMap<Theme, TextStyle>();

function base(theme: Theme) {
  let style = bases.get(theme);
  if (!style) {
    style = { color: theme.colors.text, fontFamily, ...textStyles.body };
    bases.set(theme, style);
  }
  return style;
}

export function Text({ style, ...props }: TextProps) {
  const { theme } = useTheme();
  return <NativeText {...props} style={style ? [base(theme), style] : base(theme)} />;
}
