import type { Identity } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { Modal } from "../Modal";
import { PinForm } from "./PinForm";

export function PinApproval({
  api,
  identity,
  onApproved,
  onCancel,
}: {
  api: Api;
  identity: Identity;
  onApproved: (identity: Identity) => void;
  onCancel: () => void;
}) {
  return (
    <Modal title="Confirm with your PIN" className="confirmation-modal" onClose={onCancel}>
      <PinForm api={api} identity={identity} label="Confirm" onApproved={onApproved} />
    </Modal>
  );
}
