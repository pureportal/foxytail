import type { ReactNode } from "react";
import { Alert, ScrollView } from "react-native";
import { useStyles } from "../../controls";
import { ThemedModal } from "../../ThemedModal";
import { Text } from "../../ThemedText";

export function Dialog({
  title,
  close,
  busy = false,
  dirty = false,
  error = "",
  children,
}: {
  title: string;
  close: () => void;
  busy?: boolean;
  dirty?: boolean;
  error?: string;
  children: ReactNode;
}) {
  const styles = useStyles();
  const requestClose = () => {
    if (busy) return;
    if (!dirty) {
      close();
      return;
    }
    Alert.alert(
      "Discard changes?",
      undefined,
      [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: close },
      ],
      { cancelable: true },
    );
  };
  return (
    <ThemedModal title={title} close={requestClose}>
      <ScrollView
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.form}
        keyboardShouldPersistTaps="handled"
      >
        {error !== "" && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
        {children}
      </ScrollView>
    </ThemedModal>
  );
}
