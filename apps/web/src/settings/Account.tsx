import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { ProfilePhoto } from "./ProfilePhoto";

const lockDurations = [5, 15, 30, 60] as const;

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
  run: (work: () => Promise<void>) => Promise<void>;
  changeServer: () => void;
  signOut: () => void;
}) {
  return (
    <>
      <section className="settings-section">
        <h2 className="settings-page-title">Account</h2>
        {!identity.shared && <ProfilePhoto api={api} name={identity.profile_name} run={run} />}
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
            <input name="name" required maxLength={64} defaultValue={identity.profile_name} />
          </label>
          <label>
            Username
            <input value={identity.username} readOnly />
          </label>
        </ActionForm>
      </section>
      <section className="settings-section">
        <div className="section-heading">
          <h2>PIN</h2>
          <ActionDialog label={identity.pin ? "Change PIN" : "Set PIN"} icon="lock">
            {(close) => (
              <ActionForm
                onSaved={close}
                label="Save PIN"
                success="PIN saved."
                reset
                action={async (data) => {
                  await api.request("/api/v1/protected/pin", "PUT", {
                    pin: data.get("pin"),
                    password: data.get("password"),
                  });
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
                <label>
                  Account password
                  <input
                    name="password"
                    type="password"
                    required
                    maxLength={1024}
                    autoComplete="current-password"
                  />
                </label>
              </ActionForm>
            )}
          </ActionDialog>
        </div>
      </section>
      {identity.adult && (
        <section className="settings-section">
          <h2>Protected libraries</h2>
          <div className="account-protected">
            <label>
              Lock again after
              <select
                value={identity.unlock_minutes}
                onChange={(event) => {
                  const minutes = Number(event.target.value);
                  void run(async () =>
                    onIdentity(await api.updateAccount({ unlock_minutes: minutes })),
                  );
                }}
              >
                {lockDurations.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes} minutes
                  </option>
                ))}
              </select>
            </label>
            {identity.unlocked && (
              <button
                className="button-with-icon"
                onClick={() =>
                  void run(async () => {
                    await api.lockProtected();
                    onIdentity(await api.restore());
                  })
                }
              >
                <Icon name="lock" />
                Lock now
              </button>
            )}
          </div>
        </section>
      )}
      <section className="settings-section">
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
    </>
  );
}
