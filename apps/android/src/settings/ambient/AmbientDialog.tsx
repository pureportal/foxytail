import { ThemedModal } from "../../ThemedModal";
import { AmbientSettings } from "./AmbientSettings";

export function AmbientDialog({
  run,
  close,
}: {
  run: (work: () => Promise<void>) => Promise<void>;
  close: () => void;
}) {
  return (
    <ThemedModal title="Ambient light" size="full" close={close}>
      <AmbientSettings run={run} />
    </ThemedModal>
  );
}
