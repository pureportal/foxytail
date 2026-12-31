import { useLayoutEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { message } from "@foxytail/features";
import { ErrorNotice } from "./ErrorNotice";
import { FormStatus } from "./FormStatus";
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
  const savedValues = useRef<string | null>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [, recheckValues] = useReducer((revision: number) => revision + 1, 0);
  useLayoutEffect(() => {
    if (!form.current || busy || disabled) return;
    const values = JSON.stringify(Array.from(new FormData(form.current)));
    savedValues.current ??= values;
    setDirty(values !== savedValues.current);
  });
  return (
    <form
      ref={form}
      className="action-form"
      aria-label={label}
      aria-busy={busy}
      data-unsaved={dirty || undefined}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('button[type="button"]'))
          recheckValues();
      }}
      onChange={() => {
        recheckValues();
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
            savedValues.current = null;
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
          <FormStatus shown={saved}>{success}</FormStatus>
        </div>
        {error && <ErrorNotice message={error} />}
      </fieldset>
    </form>
  );
}
