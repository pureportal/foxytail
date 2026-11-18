import { useState } from "react";
import { Image, View } from "react-native";
import { Text } from "../ThemedText";
import { usePalette } from "../palette";
import type { LauncherApp } from "./launcherStore";

export function AppGlyph({ app, size }: { app: LauncherApp; size: number }) {
  const palette = usePalette();
  const [failedIcon, setFailedIcon] = useState<string | null>(null);
  if (app.icon && failedIcon !== app.icon)
    return (
      <Image
        accessible={false}
        source={{ uri: app.icon }}
        resizeMode="contain"
        onError={() => setFailedIcon(app.icon)}
        style={{ width: size, height: size }}
      />
    );
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 4,
        backgroundColor: palette.accentSoft,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          color: palette.accent,
          fontSize: size * 0.5,
          lineHeight: size * 0.65,
          fontWeight: "700",
        }}
      >
        {Array.from(app.label)[0]?.toUpperCase()}
      </Text>
    </View>
  );
}
