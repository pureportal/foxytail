import { processColor, requireNativeComponent, StyleSheet, type ViewProps } from "react-native";
import { usePalette } from "./palette";

type Props = ViewProps & {
  base: ReturnType<typeof processColor>;
  glow: ReturnType<typeof processColor>;
  sheen: ReturnType<typeof processColor>;
};

const NativeThemeBackdrop = requireNativeComponent<Props>("FoxytailThemeBackdrop");

export function ThemeBackdrop() {
  const palette = usePalette();
  return (
    <NativeThemeBackdrop
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      base={processColor(palette.background)}
      glow={processColor(palette.backdropGlow)}
      sheen={processColor(palette.backdropSheen)}
    />
  );
}
