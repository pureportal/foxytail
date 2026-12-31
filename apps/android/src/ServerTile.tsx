import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { Icon } from "./Icon";
import { IconButton } from "./controls";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { fontFamily, textStyles } from "./typography";

export function ServerTile({
  name,
  origin,
  connecting,
  disabled,
  preferredFocus,
  connect,
  options,
}: {
  name: string;
  origin: string;
  connecting: boolean;
  disabled: boolean;
  preferredFocus?: boolean;
  connect: () => void;
  options?: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const [focused, setFocused] = useState(false);
  const avatar = Platform.isTV ? 40 : 44;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Connect to ${origin}`}
        accessibilityState={{ busy: connecting }}
        hasTVPreferredFocus={Platform.isTV && preferredFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={() => {
          if (!disabled) connect();
        }}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          padding: Platform.isTV ? 12 : 14,
          borderRadius: metrics.panelRadius,
          borderWidth: 1,
          borderColor: focused ? palette.accent : palette.hairline,
          backgroundColor: focused ? palette.surfaceHover : palette.glass,
          opacity: disabled && !connecting ? 0.55 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        })}
      >
        <View
          style={{
            width: avatar,
            height: avatar,
            borderRadius: metrics.radius + 2,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.accentTint,
            borderWidth: 1,
            borderColor: palette.accentBorder,
          }}
        >
          <Icon name="server" size={avatar / 2} color={palette.accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={[textStyles.label, { color: palette.text, fontFamily }]}>
            {name}
          </Text>
          <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted, fontFamily }]}>
            {origin.replace(/^https?:\/\//, "")}
          </Text>
        </View>
        {connecting ? (
          <ActivityIndicator size={18} color={palette.accent} accessibilityLabel="Connecting" />
        ) : (
          <Icon name="chevronRight" size={18} color={focused ? palette.text : palette.muted} />
        )}
      </Pressable>
      {options && (
        <IconButton
          icon="ellipsis"
          label={`Options for ${origin}`}
          disabled={disabled}
          action={options}
        />
      )}
    </View>
  );
}
