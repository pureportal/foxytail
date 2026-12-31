import { useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

let stack: HTMLElement | null = null;

function noticeStack() {
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "notice-stack";
    document.body.append(stack);
  }
  return stack;
}

function noticeHost() {
  return [...document.querySelectorAll("dialog[open] .modal-feedback")].at(-1) ?? noticeStack();
}

export function ErrorNotice({
  id,
  message,
  dismiss,
  children,
}: {
  id?: string;
  message: string;
  dismiss?: () => void;
  children?: ReactNode;
}) {
  const [host, setHost] = useState<Element | null>(null);
  const [dismissed, setDismissed] = useState("");
  useLayoutEffect(() => {
    const update = () => setHost(noticeHost());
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
  if (!host || dismissed === message) return null;
  return createPortal(
    <div id={id} role="alert" className="error">
      <Icon name="warning" />
      <span>{message}</span>
      {children}
      <button
        type="button"
        className="icon-button"
        aria-label="Dismiss error"
        onClick={dismiss ?? (() => setDismissed(message))}
      >
        <Icon name="close" />
      </button>
    </div>,
    host,
  );
}
