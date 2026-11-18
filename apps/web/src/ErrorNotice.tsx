import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

export function ErrorNotice({ message, dismiss }: { message: string; dismiss?: () => void }) {
  const [target, setTarget] = useState<Element | null>(null);
  useLayoutEffect(() => {
    const update = () =>
      setTarget([...document.querySelectorAll("dialog[open] .modal-feedback")].at(-1) ?? null);
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    return () => observer.disconnect();
  }, []);
  return createPortal(
    <div role="alert" className={target ? "error" : "error floating-alert"}>
      <Icon name="warning" />
      <span>{message}</span>
      {dismiss && (
        <button className="icon-button" aria-label="Dismiss error" onClick={dismiss}>
          <Icon name="close" />
        </button>
      )}
    </div>,
    target ?? document.body,
  );
}
