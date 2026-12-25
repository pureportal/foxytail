import { useEffect, useRef, useState } from "react";
import { StepUpDialog, useAuth } from "@pureportal/auth-react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { AuthKit } from "../auth/AuthKit";
import { isWindows } from "../native";
import { Spinner } from "../Spinner";
import "./settings-approval.css";

interface ApprovalProps {
  api: Api;
  identity: Identity;
  onIdentity: (identity: Identity) => void;
}

export function SettingsApproval(props: ApprovalProps) {
  return isWindows() ? (
    <PinApproval {...props} />
  ) : (
    <AuthKit locale="en">
      <AccountStepUp {...props} />
    </AuthKit>
  );
}

type StepUp = {
  methods: Parameters<typeof StepUpDialog>[0]["methods"];
  email: string | null;
};

function AccountStepUp({ api, onIdentity }: ApprovalProps) {
  const { client } = useAuth();
  const [stepUp, setStepUp] = useState<StepUp | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void Promise.all([client.config(), client.session()]).then(
      ([config, session]) =>
        active && setStepUp({ methods: config.methods, email: session.user?.email ?? null }),
      (failure: unknown) => active && setError(message(failure)),
    );
    return () => {
      active = false;
    };
  }, [client]);
  return (
    <div className="settings-approval">
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={!stepUp} onClick={() => setOpen(true)}>
        Continue
      </button>
      {open && stepUp && (
        <StepUpDialog
          methods={stepUp.methods}
          email={stepUp.email}
          onCancel={() => setOpen(false)}
          onVerified={() => {
            setOpen(false);
            void api.restore().then(onIdentity, (failure: unknown) => setError(message(failure)));
          }}
        />
      )}
    </div>
  );
}

function PinApproval({ api, identity, onIdentity }: ApprovalProps) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  if (!identity.pin)
    return <p>Set a PIN in your account settings in a browser to change settings here.</p>;
  return (
    <form
      className="settings-approval"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        void api
          .approveSettings({ pin })
          .then(onIdentity)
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
    </form>
  );
}
