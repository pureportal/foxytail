import { useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Spinner } from "../Spinner";

export function SettingsApproval({
  api,
  identity,
  onIdentity,
}: {
  api: Api;
  identity: Identity;
  onIdentity: (identity: Identity) => void;
}) {
  const [method, setMethod] = useState<"pin" | "password">(identity.pin ? "pin" : "password");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const pin = method === "pin";
  return (
    <section className="settings-approval">
      <h1>Settings</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          void api
            .approveSettings(pin ? { pin: secret } : { password: secret })
            .then(onIdentity)
            .catch((failure) => {
              setError(message(failure));
              setSecret("");
              input.current?.focus();
            })
            .finally(() => setBusy(false));
        }}
      >
        <label>
          {pin ? "PIN" : "Password"}
          <input
            ref={input}
            key={method}
            type="password"
            inputMode={pin ? "numeric" : undefined}
            autoComplete={pin ? "off" : "current-password"}
            maxLength={pin ? 12 : 1024}
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            required
            autoFocus
            disabled={busy}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? <Spinner label="Checking" /> : "Continue"}
        </button>
        {identity.pin && (
          <button
            type="button"
            className="link-button"
            disabled={busy}
            onClick={() => {
              setMethod(pin ? "password" : "pin");
              setSecret("");
              setError("");
            }}
          >
            {pin ? "Use password instead" : "Use PIN instead"}
          </button>
        )}
      </form>
    </section>
  );
}
