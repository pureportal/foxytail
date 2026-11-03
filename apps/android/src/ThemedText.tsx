import { Text as NativeText, Platform, type TextProps } from "react-native";
import { useTheme } from "./ThemeProvider";

export function Text({ style, ...props }: TextProps) {
  const { theme } = useTheme();
  return (
    <NativeText
      {...props}
      style={[
        {
          color: theme.colors.text,
          fontSize: Platform.isTV ? 20 : 16,
          lineHeight: Platform.isTV ? 28 : 24,
        },
        style,
      ]}
    />
  );
}
