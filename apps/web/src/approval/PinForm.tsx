import { useRef, useState } from "react";
import type { Identity } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { ErrorNotice } from "../ErrorNotice";
import { Spinner } from "../Spinner";
import "./pin-form.css";

export function PinForm({
  api,
  identity,
  label,
  onApproved,
}: {
  api: Api;
  identity: Identity;
  label: string;
  onApproved: (identity: Identity) => void;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  if (!identity.pin)
    return <p>Set a PIN in your account settings in a browser to change settings here.</p>;
  return (
    <form
      className="pin-form"
      aria-busy={busy}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        void api
          .approveSettings({ pin })
          .then(onApproved)
          .catch((failure) => {
            setError(message(failure));
            setPin("");
            input.current?.focus();
          })
          .finally(() => setBusy(false));
      }}
    >
      <label>
        PIN
        <input
          ref={input}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={12}
          value={pin}
          onChange={(event) => setPin(event.target.value)}
          required
          autoFocus
          readOnly={busy}
        />
      </label>
      {error && <ErrorNotice message={error} />}
      <button className="primary" disabled={busy}>
        {busy && <Spinner />}
        {label}
      </button>
    </form>
  );
}
