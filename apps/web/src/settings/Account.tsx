import { useId } from "react";
import { set_protected_pin, type Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { SecuritySettings } from "@pureportal/auth-react";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { isWindows } from "../native";
import { AccountPanel } from "./AccountPanel";
import { ProfilePhoto } from "./ProfilePhoto";
import "./setting-row.css";
import "./account.css";

const lockDurations = [5, 15, 30, 60] as const;

type Run = (work: () => Promise<void>) => Promise<void>;

function PinRow({
  api,
  identity,
  onIdentity,
}: {
  api: Api;
  identity: Identity;
  onIdentity: (identity: Identity) => void;
}) {
  return (
    <div className="setting-row">
      <div className="setting-row-text">
        <strong>PIN</strong>
      </div>
      <div className="setting-row-control">
        <ActionDialog label={identity.pin ? "Change PIN" : "Set PIN"}>
          {(close) => (
            <ActionForm
              onSaved={close}
              label="Save PIN"
              success="PIN saved."
              reset
              action={async (data) => {
                await set_protected_pin(api, { pin: String(data.get("pin")) });
                onIdentity(await api.restore());
              }}
            >
              <label>
                New PIN
                <input
                  type="password"
                  name="pin"
                  inputMode="numeric"
                  maxLength={12}
                  required
                  autoComplete="off"
                />
              </label>
            </ActionForm>
          )}
        </ActionDialog>
      </div>
    </div>
  );
}

function ProtectedLibrariesRow({
  api,
  identity,
  onIdentity,
  run,
}: {
  api: Api;
  identity: Identity;
  onIdentity: (identity: Identity) => void;
  run: Run;
}) {
  const id = useId();
  return (
    <div className="setting-row">
      <div className="setting-row-text">
        <label htmlFor={id}>Lock protected libraries after</label>
      </div>
      <div className="setting-row-control">
        {identity.unlocked && (
          <button
            onClick={() =>
              void run(async () => {
                await api.lockProtected();
                onIdentity(await api.restore());
              })
            }
          >
            Lock now
          </button>
        )}
        <select
          id={id}
          value={identity.unlockMinutes}
          onChange={(event) => {
            const minutes = Number(event.target.value);
            void run(async () => onIdentity(await api.updateAccount({ unlockMinutes: minutes })));
          }}
        >
          {lockDurations.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes} minutes
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function AccountSettings({
  api,
  identity,
  onIdentity,
  run,
  changeServer,
  signOut,
}: {
  api: Api;
  identity: Identity;
  onIdentity: (identity: Identity) => void;
  run: Run;
  changeServer: () => void;
  signOut: () => void;
}) {
  return (
    <div className="settings-list">
      <section className="settings-section">
        {!identity.shared && <ProfilePhoto api={api} name={identity.profileName} run={run} />}
        <ActionForm
          label="Save name"
          success="Name saved."
          requireChanges
          action={async (data) => {
            onIdentity(await api.updateAccount({ name: String(data.get("name") ?? "").trim() }));
          }}
        >
          <label>
            Name
            <input name="name" required maxLength={64} defaultValue={identity.profileName} />
          </label>
        </ActionForm>
        <div className="account-actions">
          <button className="button-with-icon" onClick={changeServer}>
            <Icon name="server" />
            Change server
          </button>
          <button className="button-with-icon" onClick={signOut}>
            <Icon name="signOut" />
            Sign out
          </button>
        </div>
      </section>
      {(!isWindows() || identity.adult) && (
        <div className="setting-rows">
          {!isWindows() && <PinRow api={api} identity={identity} onIdentity={onIdentity} />}
          {identity.adult && (
            <ProtectedLibrariesRow
              api={api}
              identity={identity}
              onIdentity={onIdentity}
              run={run}
            />
          )}
        </div>
      )}
      {!isWindows() && (
        <AccountPanel>
          <SecuritySettings onSignedOut={signOut} />
        </AccountPanel>
      )}
    </div>
  );
}
