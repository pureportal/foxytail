import { useEffect, useState } from "react";
import { auth_accounts, pairing_update_viewers, type Api } from "@foxytail/sdk";
import type { Device, components } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Spinner } from "../Spinner";

type Account = components["schemas"]["Account"];

export function DeviceViewers({
  api,
  device,
  close,
  onSaved,
}: {
  api: Api;
  device: Device;
  close: () => void;
  onSaved: () => Promise<void>;
}) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [viewers, setViewers] = useState(device.viewers);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    auth_accounts(api).then(
      (found) => active && setAccounts(found),
      (failure: unknown) => active && setError(message(failure)),
    );
    return () => {
      active = false;
    };
  }, [api]);
  async function save() {
    setSaving(true);
    setError("");
    try {
      await pairing_update_viewers(api, { id: device.id }, { accounts: viewers });
      await onSaved();
      close();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div>
      {accounts && (
        <fieldset className="access-options" disabled={saving}>
          <legend>Accounts on this device</legend>
          {accounts.map((account) => (
            <label key={account.id}>
              <input
                type="checkbox"
                checked={viewers.includes(account.id)}
                onChange={(event) =>
                  setViewers((current) =>
                    event.target.checked
                      ? [...current, account.id]
                      : current.filter((id) => id !== account.id),
                  )
                }
              />
              {account.name}
            </label>
          ))}
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button
          className="primary"
          disabled={!accounts || saving || viewers.length === 0}
          onClick={() => void save()}
        >
          {saving && <Spinner />}
          Save
        </button>
      </div>
    </div>
  );
}
