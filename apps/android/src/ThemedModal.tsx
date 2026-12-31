import type { ReactNode } from "react";
import { Modal, Platform, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { themeMetrics } from "@foxytail/design";
import { IconButton } from "./controls";
import { RetryLoad } from "./LoadRetry";
import { NoticeHost } from "./Notices";
import { ThemeBackdrop } from "./ThemeBackdrop";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

type Size = "dialog" | "wide" | "full";

type PanelSize = Exclude<Size, "full">;

const panelWidths: Record<PanelSize, number> = { dialog: 560, wide: 1040 };
const panelBorder = 1;
const screenEdge = Platform.isTV ? 32 : 16;
const compactHeight = 560;

export function usePanelContentWidth(size: PanelSize) {
  const { width } = useWindowDimensions();
  const { theme } = useTheme();
  const panelWidth = Math.min(width - screenEdge * 2, panelWidths[size]);
  return panelWidth - (themeMetrics(theme).padding + panelBorder) * 2;
}

export function ThemedModal({
  title,
  close,
  children,
  size = "dialog",
  steady = false,
  heading,
  closeDisabled = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  size?: Size;
  steady?: boolean | "compact";
  heading?: ReactNode;
  closeDisabled?: boolean;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const { height } = useWindowDimensions();
  const metrics = themeMetrics(theme);
  const maxHeight = height - (Platform.isTV ? 64 : 80);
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
        <ThemeBackdrop />
        <SafeAreaView
          accessibilityViewIsModal
          style={{ flex: 1, padding: Platform.isTV ? 20 : 16, gap: 8 }}
        >
          {header}
          <View style={{ flex: 1, gap: 8 }}>
            <NoticeHost>
              <RetryLoad value={null}>{children}</RetryLoad>
            </NoticeHost>
          </View>
        </SafeAreaView>
      </Modal>
    );
  return (
    <Modal transparent visible onRequestClose={close} animationType="fade">
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: palette.scrim,
          padding: screenEdge,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: panelWidths[size],
            maxHeight,
            height: steady
              ? Math.min(maxHeight, steady === "compact" ? compactHeight : maxHeight)
              : undefined,
            borderRadius: metrics.panelRadius * 1.35,
            padding: metrics.padding,
            backgroundColor: palette.surface,
            backgroundImage: `linear-gradient(180deg, ${palette.raised}8c 0%, ${palette.raised}00 35%)`,
            borderWidth: panelBorder,
            borderColor: palette.glassBorder,
            boxShadow: "0 30px 70px -20px #000000b3, 0 0 0 1px #00000033",
            gap: 12,
          }}
        >
          {header}
          <NoticeHost style={!Platform.isTV && { right: 64 }}>
            <RetryLoad value={null}>{children}</RetryLoad>
          </NoticeHost>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
