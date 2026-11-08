import { Text as NativeText, type TextProps } from "react-native";
import { useTheme } from "./ThemeProvider";
import { fontFamily, textStyles } from "./typography";

export function Text({ style, ...props }: TextProps) {
  const { theme } = useTheme();
  return (
    <NativeText
      {...props}
      style={[{ color: theme.colors.text, fontFamily, ...textStyles.body }, style]}
    />
  );
}
