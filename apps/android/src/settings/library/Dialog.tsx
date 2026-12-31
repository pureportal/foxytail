import { showDialog } from "../../ConfirmDialog";
import type { ReactNode } from "react";
import { ScrollView } from "react-native";
import { useStyles } from "../../controls";
import { ThemedModal } from "../../ThemedModal";
import { ErrorNotice } from "../../Notices";

export function Dialog({
  title,
  close,
  busy = false,
  dirty = false,
  error = "",
  steady = false,
  children,
}: {
  title: string;
  close: () => void;
  busy?: boolean;
  dirty?: boolean;
  error?: string;
  steady?: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  const requestClose = () => {
    if (busy) return;
    if (!dirty) {
      close();
      return;
    }
    showDialog("Discard changes?", undefined, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: close },
    ]);
  };
  return (
    <ThemedModal title={title} steady={steady && "compact"} close={requestClose}>
      <ScrollView
        style={steady ? { flex: 1 } : { flexGrow: 0 }}
        contentContainerStyle={styles.form}
        keyboardShouldPersistTaps="handled"
      >
        {error !== "" && <ErrorNotice message={error} />}
        {children}
      </ScrollView>
    </ThemedModal>
  );
}
