import { StyleSheet, Text as NativeText, type TextProps } from "react-native";
import { useTheme } from "./ThemeProvider";
import { fontFamily, textStyles, themeText } from "./typography";

export function Text({ style, ...props }: TextProps) {
  const { theme } = useTheme();
  const base = { color: theme.colors.text, fontFamily, ...textStyles.body };
  const own = StyleSheet.flatten(style);
  const sizes = {
    fontSize: own?.fontSize ?? base.fontSize,
    lineHeight: own?.lineHeight ?? base.lineHeight,
  };
  return <NativeText {...props} style={[base, style, themeText(theme, sizes)]} />;
}
