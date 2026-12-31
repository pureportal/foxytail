import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { Icon } from "./Icon";
import { RetryLoad } from "./LoadRetry";
import { isWindows } from "./native";
import { WindowTitlebar } from "./WindowTitlebar";
import "./modal.css";

export function Modal({
  title,
  closeLabel = "Close",
  onClose,
  busy = false,
  dirty = false,
  steady = false,
  className = "",
  initialFocus,
  children,
}: {
  title: string;
  closeLabel?: string;
  onClose: () => void;
  busy?: boolean;
  dirty?: boolean;
  steady?: boolean | "compact";
  className?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const editingFocus = useRef<HTMLElement | null>(null);
  const editingScroll = useRef(0);
  const [discarding, setDiscarding] = useState(false);
  const [contentBusy, setContentBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const closed = useRef(false);
  useEffect(() => {
    const modal = dialog.current!;
    const notices = feedback.current!;
    const trigger = document.activeElement;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    modal.showModal();
    notices.showPopover();
    const firstField = [
      ...modal.querySelectorAll<HTMLElement>(
        ".modal-content form input:not(:disabled), .modal-content form select:not(:disabled), .modal-content form textarea:not(:disabled)",
      ),
    ].find((element) => element.getClientRects().length > 0);
    (initialFocus?.current ?? firstField)?.focus({ preventScroll: true });
    return () => {
      notices.hidePopover();
      modal.close();
      document.documentElement.style.overflow = overflow;
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, [initialFocus]);
  useEffect(() => {
    const content = dialog.current!.querySelector(".modal-content")!;
    const update = () => setContentBusy(Boolean(content.querySelector('[aria-busy="true"]')));
    update();
    const observer = new MutationObserver(update);
    observer.observe(content, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-busy"],
    });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!closing) return;
    let current = true;
    void Promise.allSettled(
      dialog.current!.getAnimations().map((animation) => animation.finished),
    ).then(() => {
      if (!current || closed.current) return;
      closed.current = true;
      onClose();
    });
    return () => {
      current = false;
    };
  }, [closing, onClose]);
  useEffect(() => {
    if (discarding) stay.current?.focus();
    else if (editingFocus.current) {
      if (dialog.current) dialog.current.scrollTop = editingScroll.current;
      editingFocus.current.focus({ preventScroll: true });
      editingFocus.current = null;
    }
  }, [discarding]);
  function requestClose() {
    if (busy || dialog.current?.querySelector('[aria-busy="true"]')) return;
    if (dirty || dialog.current?.querySelector('[data-unsaved="true"]')) {
      if (!discarding && document.activeElement instanceof HTMLElement) {
        editingFocus.current = document.activeElement;
        editingScroll.current = dialog.current?.scrollTop ?? 0;
      }
      setDiscarding(true);
    } else setClosing(true);
  }
  const closeButton = (
    <button
      type="button"
      className="icon-button"
      aria-label={closeLabel}
      disabled={busy || contentBusy}
      onClick={() => (discarding ? setDiscarding(false) : requestClose())}
    >
      <Icon name="close" />
    </button>
  );
  return (
    <dialog
      ref={dialog}
      className={`modal ${steady ? "modal-steady " : ""}${steady === "compact" ? "modal-steady-compact " : ""}${className}`}
      aria-labelledby={id}
      data-unsaved={dirty || undefined}
      data-discarding={discarding || undefined}
      data-closing={closing || undefined}
      onKeyDown={(event) => {
        if (event.defaultPrevented) return;
        if (event.key === "Escape") {
          event.preventDefault();
          if (discarding) setDiscarding(false);
          else requestClose();
          return;
        }
        if (event.key !== "Tab") return;
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
          ),
        ].filter((element) => element.getClientRects().length > 0);
        const first = controls[0];
        const last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (discarding) setDiscarding(false);
        else requestClose();
      }}
    >
      <div className="modal-heading">
        {isWindows() ? (
          <WindowTitlebar title={<h2 id={id}>{title}</h2>} controls={false}>
            {closeButton}
          </WindowTitlebar>
        ) : (
          <>
            <h2 id={id}>{title}</h2>
            {closeButton}
          </>
        )}
      </div>
      <div ref={feedback} popover="manual" className="modal-feedback" />
      {discarding && (
        <div className="discard-changes" role="alert">
          <p>Discard unsaved changes?</p>
          <div className="row">
            <button ref={stay} type="button" onClick={() => setDiscarding(false)}>
              Keep editing
            </button>
            <button type="button" className="danger" onClick={() => setClosing(true)}>
              Discard changes
            </button>
          </div>
        </div>
      )}
      <div className="modal-content" hidden={discarding}>
        <RetryLoad value={null}>{children}</RetryLoad>
      </div>
    </dialog>
  );
}
