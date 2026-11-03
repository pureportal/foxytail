import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Modal } from "./Modal";

type Confirm = (message: string, action?: string) => Promise<boolean>;
const ConfirmationContext = createContext<Confirm | null>(null);

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<{ message: string; action: string } | null>(null);
  const resolve = useRef<((confirmed: boolean) => void) | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useCallback<Confirm>((message, action = "Confirm") => {
    if (resolve.current) return Promise.resolve(false);
    setRequest({ message, action });
    return new Promise<boolean>((complete) => {
      resolve.current = complete;
    });
  }, []);
  function finish(confirmed: boolean) {
    resolve.current?.(confirmed);
    resolve.current = null;
    setRequest(null);
  }
  return (
    <ConfirmationContext value={confirm}>
      {children}
      {request && (
        <Modal
          title={request.action}
          onClose={() => finish(false)}
          className="confirmation-modal"
          initialFocus={cancel}
        >
          <p>{request.message}</p>
          <div className="modal-actions">
            <button ref={cancel} onClick={() => finish(false)}>
              Cancel
            </button>
            <button className="danger" onClick={() => finish(true)}>
              {request.action}
            </button>
          </div>
        </Modal>
      )}
    </ConfirmationContext>
  );
}

export function useConfirm() {
  const confirm = useContext(ConfirmationContext);
  if (!confirm) throw new Error("ConfirmationProvider is required");
  return confirm;
}
