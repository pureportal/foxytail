import type { Api } from "@foxytail/sdk";
import type { ArtworkRef } from "@foxytail/contracts";
import { ArtworkEditor } from "./ArtworkEditor";
import { Modal } from "./Modal";
import type { ArtworkTarget } from "./catalogActions";

export function ArtworkDialog({
  api,
  target,
  run,
  onChange,
  onClose,
}: {
  api: Api;
  target: ArtworkTarget;
  run: (work: () => Promise<void>) => Promise<void>;
  onChange: (artwork: ArtworkRef | null) => Promise<void>;
  onClose: () => void;
}) {
  return (
    <Modal title={`Artwork · ${target.title}`} onClose={onClose}>
      <ArtworkEditor
        api={api}
        kind={target.kind}
        id={target.id}
        title={target.title}
        run={run}
        expanded
        onChange={onChange}
      />
    </Modal>
  );
}
