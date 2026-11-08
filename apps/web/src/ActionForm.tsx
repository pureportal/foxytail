import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { message } from "@foxytail/features";
import { Spinner } from "./Spinner";

export function ActionForm({
  action,
  label,
  success,
  reset = false,
  disabled = false,
  requireChanges = false,
  onSaved,
  children,
}: {
  action: (data: FormData) => Promise<void>;
  label: string;
  success: string;
  reset?: boolean;
  disabled?: boolean;
  requireChanges?: boolean;
  onSaved?: () => void;
  children: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const savedValues = useRef("");
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  useLayoutEffect(() => {
    if (!form.current || busy || disabled) return;
    const values = JSON.stringify(Array.from(new FormData(form.current)));
    if (dirty) setDirty(values !== savedValues.current);
    else savedValues.current = values;
  });
  return (
    <form
      ref={form}
      className="action-form"
      aria-label={label}
      aria-busy={busy}
      data-unsaved={dirty || undefined}
      onChange={(event) => {
        setDirty(
          JSON.stringify(Array.from(new FormData(event.currentTarget))) !== savedValues.current,
        );
        setSaved(false);
        setError("");
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending.current) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        pending.current = true;
        setBusy(true);
        setError("");
        setSaved(false);
        void action(data)
          .then(() => {
            if (reset) form.reset();
            setSaved(true);
            setDirty(false);
            onSaved?.();
          })
          .catch((error) => setError(message(error)))
          .finally(() => {
            pending.current = false;
            setBusy(false);
          });
      }}
    >
      <fieldset disabled={busy || disabled}>
        {children}
        <div className="form-actions">
          <button className="primary" disabled={busy || disabled || (requireChanges && !dirty)}>
            {busy && <Spinner />}
            {label}
          </button>
          {saved && <span role="status">{success}</span>}
        </div>
      </fieldset>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
