import { useRef } from "react";
import { Modal } from "./Modal";

export function StillWatching({
  onContinue,
  onStop,
}: {
  onContinue: () => void;
  onStop: () => void;
}) {
  const proceed = useRef<HTMLButtonElement>(null);
  return (
    <Modal
      title="Still watching?"
      onClose={onStop}
      className="confirmation-modal"
      initialFocus={proceed}
    >
      <div className="modal-actions">
        <button onClick={onStop}>Stop</button>
        <button ref={proceed} className="primary" onClick={onContinue}>
          Keep watching
        </button>
      </div>
    </Modal>
  );
}
