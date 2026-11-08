import type { ReactNode } from "react";
import { Modal, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { themeMetrics } from "@foxytail/design";
import { IconButton } from "./controls";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

export function ThemedModal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const { height } = useWindowDimensions();
  const metrics = themeMetrics(theme);
  return (
    <Modal transparent visible onRequestClose={close} animationType="none">
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: palette.scrim,
          padding: 16,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: 560,
            maxHeight: height - 80,
            borderRadius: metrics.panelRadius,
            padding: metrics.padding,
            backgroundColor: palette.surface,
            borderWidth: 1,
            borderColor: palette.hairlineStrong,
            boxShadow: "0 30px 70px -20px #000000b3",
            gap: 12,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <Text accessibilityRole="header" style={[textStyles.section, { flexShrink: 1 }]}>
              {title}
            </Text>
            <IconButton icon="close" label={"Close " + title.toLowerCase()} action={close} />
          </View>
          {children}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
