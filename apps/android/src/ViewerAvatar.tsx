import { viewerInitial } from "@foxytail/features";
import { Image, View } from "react-native";
import { Text } from "./ThemedText";
import { usePalette } from "./palette";

export function ViewerAvatar({
  name,
  avatar,
  size,
  chosen = false,
}: {
  name: string;
  avatar?: string | null;
  size: number;
  chosen?: boolean;
}) {
  const palette = usePalette();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: chosen && !avatar ? palette.accent : palette.accentSoft,
      }}
    >
      {avatar ? (
        <Image source={{ uri: avatar }} style={{ width: size, height: size }} />
      ) : (
        <Text
          style={{
            fontSize: size * 0.38,
            lineHeight: size * 0.5,
            fontWeight: "700",
            color: chosen ? palette.onAccent : palette.text,
          }}
        >
          {viewerInitial(name)}
        </Text>
      )}
    </View>
  );
}
