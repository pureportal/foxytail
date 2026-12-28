import { useState } from "react";
import { Pressable, View } from "react-native";
import type { RequestSummary } from "@foxytail/contracts";
import { requestGroupLabels } from "@foxytail/features";
import { themeMetrics } from "@foxytail/design";
import { FocusRow, type RowAnchor } from "./FocusRow";
import { Icon, type IconName } from "./Icon";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";

function StatusTile({
  icon,
  count,
  label,
  attention = false,
  open,
}: {
  icon: IconName;
  count: number;
  label: string;
  attention?: boolean;
  open: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  if (count === 0) return null;
  const tone = attention ? palette.warning : palette.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${count} ${label}`}
      onPress={open}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        flexGrow: 1,
        flexBasis: 220,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        minHeight: 64,
        paddingHorizontal: 16,
        borderRadius: themeMetrics(theme).panelRadius,
        borderWidth: 1,
        borderColor: attention ? `${palette.warning}66` : palette.hairline,
        backgroundColor: focused ? palette.surfaceHover : palette.surface,
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
        outlineOffset: 2,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: themeMetrics(theme).radius,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: `${tone}2e`,
        }}
      >
        <Icon name={icon} size={20} color={tone} />
      </View>
      <Text style={{ fontSize: 26, lineHeight: 30, fontWeight: "800", color: palette.text }}>
        {count}
      </Text>
      <Text style={[textStyles.label, { flex: 1, color: palette.muted }]} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="chevronRight" size={16} color={palette.muted} />
    </Pressable>
  );
}

export function RequestStatus({
  summary,
  open,
  anchor,
}: {
  summary: RequestSummary;
  open: () => void;
  anchor: RowAnchor;
}) {
  if (summary.active + summary.attention + summary.approval === 0) return null;
  return (
    <View onLayout={anchor.onLayout} style={{ marginBottom: 28 }}>
      <FocusRow anchor={anchor.anchor}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          <StatusTile
            icon="info"
            attention
            count={summary.attention}
            label={requestGroupLabels.attention}
            open={open}
          />
          <StatusTile
            icon="requests"
            count={summary.approval}
            label={requestGroupLabels.approval}
            open={open}
          />
          <StatusTile
            icon="download"
            count={summary.active}
            label={requestGroupLabels.active}
            open={open}
          />
        </View>
      </FocusRow>
    </View>
  );
}
