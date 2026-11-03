import type { Api } from "@foxytail/sdk";
import type { Identity, Profile } from "@foxytail/contracts";
import { ActionForm } from "../ActionForm";
import { ActionDialog } from "../ActionDialog";
import { Icon } from "../Icon";

export function ProfileSettings({
  api,
  identity,
  profiles,
  disabled,
  refresh,
  onProfile,
  run,
  mayLeave,
  changeServer,
  signOut,
}: {
  api: Api;
  identity: Identity;
  profiles: Profile[];
  disabled: boolean;
  refresh: () => Promise<void>;
  onProfile: (identity: Identity) => void;
  run: (work: () => Promise<void>) => Promise<void>;
  mayLeave: () => Promise<boolean>;
  changeServer: () => void;
  signOut: () => void;
}) {
  return (
    <>
      <section className="settings-section">
        <div className="section-heading">
          <h2 className="settings-page-title">Profiles</h2>
          {identity.admin && (
            <ActionDialog label="Create profile" icon="plus">
              {(close) => (
                <ActionForm
                  onSaved={close}
                  label="Create profile"
                  success="Profile created."
                  reset
                  action={async (data) => {
                    await api.request("/api/v1/profiles", "POST", {
                      name: data.get("name"),
                      adult: data.get("adult") === "on",
                    });
                    await refresh();
                  }}
                >
                  <label>
                    Profile name
                    <input name="name" required maxLength={64} />
                  </label>
                  {identity.adult && (
                    <label>
                      <input name="adult" type="checkbox" />
                      Adult profile
                    </label>
                  )}
                </ActionForm>
              )}
            </ActionDialog>
          )}
        </div>
        <label className="profile-choice">
          Profile
          <select
            disabled={disabled}
            value={identity.profile_id}
            onChange={(event) => {
              const profile = event.target.value;
              void run(async () => {
                if (await mayLeave()) onProfile(await api.activateProfile(profile));
              });
            }}
          >
            {profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </select>
        </label>
      </section>
      {identity.adult && (
        <section className="settings-section">
          <div className="section-heading">
            <h2>Protected libraries</h2>
            <ActionDialog label="Change PIN" icon="lock">
              {(close) => (
                <ActionForm
                  onSaved={close}
                  label="Set PIN"
                  success="PIN updated."
                  reset
                  action={async (data) => {
                    await api.request("/api/v1/protected/pin", "PUT", {
                      pin: data.get("pin"),
                      password: data.get("password"),
                    });
                    onProfile(await api.restore());
                  }}
                >
                  <label>
                    New PIN
                    <input
                      type="password"
                      name="pin"
                      minLength={6}
                      maxLength={128}
                      required
                      autoComplete="new-password"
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
      )}
      <section className="settings-section">
        <h2>{identity.username}</h2>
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
