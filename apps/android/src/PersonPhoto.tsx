import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { initials } from "@foxytail/features";
import { artworkFill } from "./ArtworkImage";
import { DiscoverImage } from "./DiscoverImage";
import { Text } from "./ThemedText";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

type Photo = {
  api: Api;
  name: string;
  profile?: string | null;
};

export function PersonPhoto({
  api,
  name,
  profile,
  size,
  image,
  focused = false,
}: Photo & { size: number; image: "w185" | "w342"; focused?: boolean }) {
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
        backgroundColor: palette.raised,
        borderWidth: 2,
        borderColor: focused ? palette.accent : palette.hairline,
      }}
    >
      <Text style={[textStyles.label, { color: palette.muted }]}>{initials(name)}</Text>
      {profile && <DiscoverImage api={api} file={profile} size={image} style={artworkFill} />}
    </View>
  );
}

const cardPhoto = Platform.isTV ? 84 : 76;
const cardWidth = cardPhoto + 36;

export function PersonCard({
  api,
  name,
  detail,
  profile,
  open,
}: Photo & { detail?: string | null; open: () => void }) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${name}, ${detail}` : name}
      onPress={open}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        width: cardWidth,
        alignItems: "center",
        gap: 8,
        padding: 4,
        transform: [{ scale: focused ? 1.05 : pressed ? 0.97 : 1 }],
      })}
    >
      <PersonPhoto
        api={api}
        name={name}
        profile={profile}
        size={cardPhoto}
        image="w185"
        focused={focused}
      />
      <Text
        numberOfLines={2}
        style={[
          textStyles.small,
          {
            fontWeight: "600",
            textAlign: "center",
            color: focused ? palette.accent : palette.text,
          },
        ]}
      >
        {name}
      </Text>
      {detail && (
        <Text
          numberOfLines={1}
          style={[textStyles.small, { fontSize: 12, textAlign: "center", color: palette.muted }]}
        >
          {detail}
        </Text>
      )}
    </Pressable>
  );
}
