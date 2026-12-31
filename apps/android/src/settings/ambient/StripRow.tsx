import { useState } from "react";
import { Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import type { AmbientController } from "@foxytail/features";
import { useActionMenu } from "../../ActionMenu";
import { Icon } from "../../Icon";
import { Text } from "../../ThemedText";
import { useTheme } from "../../ThemeProvider";
import { usePalette } from "../../palette";
import { textStyles } from "../../typography";
import { StripPicture } from "./StripPicture";

export function StripRow({
  controller,
  edit,
  guide,
  remove,
}: {
  controller: AmbientController;
  edit: () => void;
  guide: () => void;
  remove: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const { pressProps, menu } = useActionMenu(controller.name, () => [
    { title: "Edit", icon: "edit", action: edit },
    { title: "Set up with the lights", icon: "lightbulb", action: guide },
    { title: "Remove", icon: "trash", destructive: true, action: remove },
  ]);
  return (
    <>
      <Pressable
        {...pressProps}
        accessibilityRole="button"
        accessibilityLabel={`${controller.name}, ${controller.ledCount} LEDs`}
        onPress={edit}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 16,
          padding: 10,
          paddingRight: 14,
          borderRadius: themeMetrics(theme).radius,
          borderWidth: 1,
          borderColor: palette.hairline,
          backgroundColor: focused || pressed ? palette.surfaceHover : palette.surface,
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineWidth: focused ? 2 : 0,
          outlineOffset: 2,
        })}
      >
        <View pointerEvents="none" style={{ width: 104 }}>
          <StripPicture segments={controller.segments} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={[textStyles.label, { color: palette.text }]}>
            {controller.name}
          </Text>
          <Text style={[textStyles.small, { color: palette.muted }]}>
            {`${controller.ledCount} LEDs`}
          </Text>
        </View>
        <Icon name="chevronRight" size={16} color={palette.muted} />
      </Pressable>
      {menu}
    </>
  );
}
