import type { ReactNode } from "react";
import { Modal, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { themeMetrics } from "@foxytail/design";
import { Button } from "./controls";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";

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
  const { height } = useWindowDimensions();
  const metrics = themeMetrics(theme);
  return (
    <Modal transparent visible onRequestClose={close} animationType="none">
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: "#0009",
          padding: 16,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: 680,
            maxHeight: height - 80,
            borderRadius: metrics.panelRadius,
            padding: metrics.padding,
            backgroundColor: theme.colors.surface,
            borderWidth: 1,
            borderColor: theme.colors.border,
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
            <Text
              accessibilityRole="header"
              style={{ fontSize: 24, fontWeight: "700", flexShrink: 1 }}
            >
              {title}
            </Text>
            <Button title="Close" label={"Close " + title.toLowerCase()} action={close} />
          </View>
          {children}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
