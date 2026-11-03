import { useCallback, useEffect, useState } from "react";
import { auth_accounts, type Api } from "@foxytail/sdk";
import type { Identity, Library, components } from "@foxytail/contracts";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { useAdvanced } from "./advanced";

type Account = components["schemas"]["Account"];
type AccountProfile = components["schemas"]["AccountProfile"];

function PasswordField({ minLength }: { minLength: number | null }) {
  return (
    <label>
      Password
      <input
        name="password"
        type="password"
        minLength={minLength ?? undefined}
        maxLength={1024}
        required
        autoComplete="new-password"
      />
    </label>
  );
}

function CreateAccount({
  api,
  libraries,
  passwordMinLength,
  refresh,
  grant,
  onSaved,
}: {
  api: Api;
  libraries: Library[];
  passwordMinLength: number | null;
  refresh: () => Promise<Account[]>;
  grant: (library: string, profile: string, allow: boolean) => Promise<void>;
  onSaved: () => void;
}) {
  const advanced = useAdvanced();
  const shared = libraries.filter((library) => !library.protected);
  return (
    <ActionForm
      label="Create account"
      success="Account created."
      reset
      disabled={passwordMinLength === null}
      onSaved={onSaved}
      action={async (data) => {
        const admin = data.get("admin") === "on";
        const { id } = await api.request<{ id: string }>("/api/v1/accounts", "POST", {
          username: data.get("username"),
          password: data.get("password"),
          adult: admin || data.get("adult") === "on",
          admin,
        });
        const profile = (await refresh()).find((account) => account.id === id)?.profiles[0];
        if (!profile) return;
        for (const library of data.getAll("library"))
          await grant(String(library), profile.id, true);
        await refresh();
      }}
    >
      <label>
        Username
        <input name="username" required maxLength={64} autoComplete="off" />
      </label>
      <PasswordField minLength={passwordMinLength} />
      {shared.length > 0 && (
        <fieldset className="full-width access-options">
          <legend>Libraries</legend>
          {shared.map((library) => (
            <label key={library.id}>
              <input name="library" value={library.id} type="checkbox" defaultChecked />
              {library.name}
            </label>
          ))}
        </fieldset>
      )}
      <label>
        <input name="adult" type="checkbox" />
        Adult account
      </label>
      {advanced && (
        <label>
          <input name="admin" type="checkbox" />
          Administrator
        </label>
      )}
    </ActionForm>
  );
}

function ProfileAccess({
  account,
  profile,
  libraries,
  busy,
  grant,
}: {
  account: Account;
  profile: AccountProfile;
  libraries: Library[];
  busy: boolean;
  grant: (library: string, profile: string, allow: boolean) => Promise<void>;
}) {
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const visible = libraries.filter(
    (library) => !library.protected || (account.adult && profile.adult),
  );
  if (!visible.length) return null;
  return (
    <fieldset className="access-options">
      <legend>{account.profiles.length > 1 ? profile.name : "Libraries"}</legend>
      {visible.map((library) => {
        const always = account.admin && profile.adult && !library.protected;
        return (
          <label key={library.id}>
            <input
              type="checkbox"
              checked={always || (pending[library.id] ?? profile.libraries.includes(library.id))}
              disabled={always || busy}
              onChange={(event) => {
                const allow = event.target.checked;
                setPending((current) => ({ ...current, [library.id]: allow }));
                void grant(library.id, profile.id, allow).finally(() =>
                  setPending((current) => {
                    const next = { ...current };
                    delete next[library.id];
                    return next;
                  }),
                );
              }}
            />
            {library.protected && <Icon name="lock" />}
            {library.name}
          </label>
        );
      })}
    </fieldset>
  );
}

export function UserSettings({
  api,
  identity,
  libraries,
  passwordMinLength,
  run,
}: {
  api: Api;
  identity: Identity;
  libraries: Library[];
  passwordMinLength: number | null;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const accounts = await auth_accounts(api);
    setAccounts(accounts);
    return accounts;
  }, [api]);
  useEffect(() => {
    void run(async () => {
      await refresh();
    });
  }, [run, refresh]);
  const grant = useCallback(
    async (library: string, profile: string, allow: boolean) => {
      await api.request(`/api/v1/libraries/${library}/grants`, "PUT", {
        profile_id: profile,
        allow,
      });
    },
    [api],
  );
  return (
    <section className="settings-list" aria-busy={!accounts}>
      <div className="section-heading">
        <h2 className="settings-page-title">Users</h2>
        <ActionDialog label="Create account" icon="plus" primary>
          {(close) => (
            <CreateAccount
              api={api}
              libraries={libraries}
              passwordMinLength={passwordMinLength}
              refresh={refresh}
              grant={grant}
              onSaved={close}
            />
          )}
        </ActionDialog>
      </div>
      <ul className="account-list">
        {accounts?.map((account) => (
          <li key={account.id} className="account-card">
            <div className="account-card-header">
              <div className="integration-card-title">
                <h3>{account.username}</h3>
                <p>
                  {[account.admin && "Administrator", account.id === identity.account_id && "You"]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {account.id !== identity.account_id && (
                <ActionDialog
                  label="Reset password"
                  icon="lock"
                  title={`Reset password for ${account.username}`}
                >
                  {(close) => (
                    <ActionForm
                      label="Reset password"
                      success="Password changed."
                      onSaved={close}
                      disabled={passwordMinLength === null}
                      action={async (data) => {
                        await api.request(`/api/v1/accounts/${account.id}/password`, "PUT", {
                          password: data.get("password"),
                        });
                      }}
                    >
                      <PasswordField minLength={passwordMinLength} />
                    </ActionForm>
                  )}
                </ActionDialog>
              )}
            </div>
            {account.profiles.map((profile) => (
              <ProfileAccess
                key={profile.id}
                account={account}
                profile={profile}
                libraries={libraries}
                busy={busy}
                grant={(library, profileId, allow) => {
                  setBusy(true);
                  return run(async () => {
                    try {
                      await grant(library, profileId, allow);
                      await refresh();
                    } finally {
                      setBusy(false);
                    }
                  });
                }}
              />
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
