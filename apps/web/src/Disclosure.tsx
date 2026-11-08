import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

const expandedPreferences = new Map<string, boolean>();

export function Disclosure({
  label = "Advanced options",
  expandedLabel = "Hide advanced options",
  rememberKey,
  children,
}: {
  label?: string;
  expandedLabel?: string;
  rememberKey?: string;
  children: ReactNode;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(() =>
    rememberKey ? expandedPreferences.get(rememberKey) === true : false,
  );
  const invalidControl = useRef<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!expanded || !invalidControl.current) return;
    const control = invalidControl.current;
    invalidControl.current = null;
    control.focus();
    control.reportValidity();
  }, [expanded]);
  return (
    <div className="disclosure">
      <button
        type="button"
        className="disclosure-trigger"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => {
          const next = !expanded;
          if (rememberKey) expandedPreferences.set(rememberKey, next);
          setExpanded(next);
        }}
      >
        <Icon name="chevronRight" />
        {expanded ? expandedLabel : label}
      </button>
      <div
        id={id}
        hidden={!expanded}
        className="disclosure-content"
        onInvalidCapture={(event) => {
          if (expanded) return;
          const control = event.target;
          if (
            control instanceof HTMLInputElement ||
            control instanceof HTMLSelectElement ||
            control instanceof HTMLTextAreaElement
          ) {
            event.preventDefault();
            invalidControl.current ??= control;
            setExpanded(true);
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
