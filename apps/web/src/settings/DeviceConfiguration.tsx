import { useEffect, useState } from "react";
import { auth_accounts, pairing_configure_device, type Api } from "@foxytail/sdk";
import type { Device, components } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { SectionSpinner, Spinner } from "../Spinner";

type Account = components["schemas"]["Account"];

export function DeviceConfiguration({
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
  const [name, setName] = useState(device.name);
  const [shared, setShared] = useState(device.shared);
  const [owner, setOwner] = useState(device.account_id);
  const [administration, setAdministration] = useState(device.administration);
  const [viewers, setViewers] = useState(device.shared ? device.viewers : [device.account_id]);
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
  const ownerAccount = accounts?.find((account) => account.id === owner);
  const administrable = !shared && Boolean(ownerAccount?.admin);
  const switching =
    shared !== device.shared ||
    (shared ? !viewers.includes(device.account_id) : owner !== device.account_id);
  async function save() {
    setSaving(true);
    setError("");
    try {
      await pairing_configure_device(
        api,
        { id: device.id },
        {
          name: name.trim(),
          access: shared
            ? { mode: "shared", viewers }
            : { mode: "personal", account: owner, administration: administrable && administration },
        },
      );
      await onSaved();
      close();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="device-configuration"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label>
        Name
        <input
          value={name}
          maxLength={80}
          required
          disabled={saving}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {accounts && (
        <>
          <fieldset className="device-mode" disabled={saving}>
            <legend>Who uses this device</legend>
            <label>
              <input type="radio" checked={!shared} onChange={() => setShared(false)} />
              One account
            </label>
            <label>
              <input type="radio" checked={shared} onChange={() => setShared(true)} />
              Shared
            </label>
          </fieldset>
          {!shared && (
            <label>
              Account
              <select
                value={owner}
                disabled={saving}
                onChange={(event) => setOwner(event.target.value)}
              >
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {administrable && (
            <label className="device-configuration-check">
              <input
                type="checkbox"
                checked={administration}
                disabled={saving}
                onChange={(event) => setAdministration(event.target.checked)}
              />
              Administration
            </label>
          )}
          {administrable && administration && !device.administration && (
            <p>Allows this device to manage the server.</p>
          )}
          {shared && (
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
          {switching && (
            <p>
              {shared
                ? "Playback on this device stops and it asks who is watching."
                : `Playback on this device stops and it locks until ${ownerAccount?.name ?? "the account"} unlocks it.`}
            </p>
          )}
        </>
      )}
      {!accounts && !error && <SectionSpinner label="Loading" />}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="row">
        <button
          className="primary"
          disabled={!accounts || saving || !name.trim() || (shared && viewers.length === 0)}
        >
          {saving && <Spinner />}
          Save
        </button>
      </div>
    </form>
  );
}
