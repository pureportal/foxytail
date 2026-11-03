import { Appearance } from "./Appearance";
import { ThemedModal } from "./ThemedModal";

export function AppearanceDialog({ close }: { close: () => void }) {
  return (
    <ThemedModal title="Appearance" close={close}>
      <Appearance />
    </ThemedModal>
  );
}
