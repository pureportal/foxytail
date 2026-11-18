import type { ReactNode } from "react";
import { Modal, Platform, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { themeMetrics } from "@foxytail/design";
import { IconButton } from "./controls";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

type Size = "dialog" | "wide" | "full";

const panelWidths: Record<Exclude<Size, "full">, number> = { dialog: 560, wide: 1040 };

export function ThemedModal({
  title,
  close,
  children,
  size = "dialog",
  heading,
  closeDisabled = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  size?: Size;
  heading?: ReactNode;
  closeDisabled?: boolean;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const { height } = useWindowDimensions();
  const metrics = themeMetrics(theme);
  const shownHeading =
    heading === undefined ? (
      <Text accessibilityRole="header" style={[textStyles.section, { flexShrink: 1 }]}>
        {title}
      </Text>
    ) : (
      heading
    );
  const header = (shownHeading !== null || !Platform.isTV) && (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      }}
    >
      {shownHeading ?? <View />}
      {!Platform.isTV && (
        <IconButton
          icon="close"
          label={"Close " + title.toLowerCase()}
          disabled={closeDisabled}
          action={close}
        />
      )}
    </View>
  );
  if (size === "full")
    return (
      <Modal visible onRequestClose={close} animationType="none">
        <SafeAreaView
          accessibilityViewIsModal
          style={{
            flex: 1,
            backgroundColor: theme.colors.background,
            backgroundImage: palette.ambient,
            padding: Platform.isTV ? 20 : 16,
            gap: 8,
          }}
        >
          {header}
          {children}
        </SafeAreaView>
      </Modal>
    );
  return (
    <Modal transparent visible onRequestClose={close} animationType="fade">
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: palette.scrim,
          padding: Platform.isTV ? 32 : 16,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: panelWidths[size],
            maxHeight: height - (Platform.isTV ? 64 : 80),
            borderRadius: metrics.panelRadius * 1.35,
            padding: metrics.padding,
            backgroundColor: palette.surface,
            backgroundImage: `linear-gradient(180deg, ${palette.raised}8c 0%, ${palette.raised}00 35%)`,
            borderWidth: 1,
            borderColor: palette.glassBorder,
            boxShadow: "0 30px 70px -20px #000000b3, 0 0 0 1px #00000033",
            gap: 12,
          }}
        >
          {header}
          {children}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
