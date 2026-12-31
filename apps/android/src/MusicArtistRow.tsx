import { useState } from "react";
import { Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import type { MusicArtist } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { ArtworkImage, artworkFill } from "./ArtworkImage";
import { IconButton } from "./controls";
import { Icon } from "./Icon";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";

const portraitSize = 48;

export function MusicArtistRow({
  api,
  artist,
  selected,
  open,
  edit,
}: {
  api: Api;
  artist: MusicArtist;
  selected: boolean;
  open: () => void;
  edit?: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={artist.name}
        accessibilityState={{ selected }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={open}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: themeMetrics(theme).radius,
          backgroundColor: focused || pressed ? palette.surfaceHover : undefined,
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineWidth: focused ? 2 : 0,
          outlineOffset: -2,
        })}
      >
        <View
          style={{
            width: portraitSize,
            height: portraitSize,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: portraitSize / 2,
            overflow: "hidden",
            backgroundColor: palette.raised,
          }}
        >
          <Icon name="users" size={20} color={palette.muted} />
          {artist.artwork && (
            <ArtworkImage api={api} artwork={artist.artwork} style={artworkFill} />
          )}
        </View>
        <Text
          numberOfLines={1}
          style={[textStyles.label, { flex: 1, color: selected ? palette.accent : palette.text }]}
        >
          {artist.name}
        </Text>
      </Pressable>
      {edit && <IconButton icon="edit" label={`Edit artist ${artist.name}`} action={edit} />}
    </View>
  );
}
