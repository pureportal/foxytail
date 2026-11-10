import { useCallback, useState } from "react";
import { auth_delete_account, type Api } from "@foxytail/sdk";
import type { Identity, Library, components } from "@foxytail/contracts";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import { useAdvanced } from "./advanced";

type Account = components["schemas"]["Account"];
type AccountType = "standard" | "adult" | "child";

const accountTypes: [AccountType, string][] = [
  ["standard", "Standard"],
  ["adult", "Adult"],
  ["child", "Child"],
];

function accountType(account: Account): AccountType {
  return account.child ? "child" : account.adult ? "adult" : "standard";
}

function roles(type: AccountType, admin: boolean) {
  return {
    adult: admin || type === "adult",
    child: !admin && type === "child",
    admin,
  };
}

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

function TypeField({ value }: { value: AccountType }) {
  return (
    <label>
      Type
      <select name="type" defaultValue={value}>
        {accountTypes.map(([type, label]) => (
          <option key={type} value={type}>
            {label}
          </option>
        ))}
      </select>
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
  refresh: () => Promise<void>;
  grant: (library: string, account: string, allow: boolean) => Promise<void>;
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
        const { id } = await api.request<{ id: string }>("/api/v1/accounts", "POST", {
          name: data.get("name"),
          username: data.get("username"),
          password: data.get("password"),
          ...roles(data.get("type") as AccountType, data.get("admin") === "on"),
        });
        for (const library of data.getAll("library")) await grant(String(library), id, true);
        await refresh();
      }}
    >
      <label>
        Name
        <input name="name" maxLength={64} autoComplete="off" />
      </label>
      <label>
        Username
        <input name="username" required maxLength={64} autoComplete="off" />
      </label>
      <PasswordField minLength={passwordMinLength} />
      <TypeField value="standard" />
      {advanced && (
        <label>
          <input name="admin" type="checkbox" />
          Administrator
        </label>
      )}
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
    </ActionForm>
  );
}

function LibraryAccess({
  account,
  libraries,
  busy,
  grant,
}: {
  account: Account;
  libraries: Library[];
  busy: boolean;
  grant: (library: string, allow: boolean) => Promise<void>;
}) {
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const visible = libraries.filter((library) => !library.protected || account.adult);
  if (!visible.length) return null;
  return (
    <fieldset className="access-options">
      <legend>Libraries</legend>
      {visible.map((library) => {
        const always = account.admin && !library.protected;
        return (
          <label key={library.id}>
            <input
              type="checkbox"
              checked={always || (pending[library.id] ?? account.libraries.includes(library.id))}
              disabled={always || busy}
              onChange={(event) => {
                const allow = event.target.checked;
                setPending((current) => ({ ...current, [library.id]: allow }));
                void grant(library.id, allow).finally(() =>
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
  accounts,
  passwordMinLength,
  refresh,
  run,
}: {
  api: Api;
  identity: Identity;
  libraries: Library[];
  accounts: Account[];
  passwordMinLength: number | null;
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const advanced = useAdvanced();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const grant = useCallback(
    async (library: string, account: string, allow: boolean) => {
      await api.request(`/api/v1/libraries/${library}/grants`, "PUT", {
        account_id: account,
        allow,
      });
    },
    [api],
  );
  return (
    <section className="settings-list">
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
        {accounts.map((account) => {
          const own = account.id === identity.account_id;
          return (
            <li key={account.id} className="account-card">
              <div className="account-card-header">
                <div className="integration-card-title">
                  <h3>{account.name}</h3>
                  <p>
                    {[
                      account.username !== account.name && account.username,
                      account.admin && "Administrator",
                      account.child ? "Child" : account.adult && "Adult",
                      own && "You",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="account-card-actions">
                  <ActionDialog label="Edit" icon="edit" title={`Edit ${account.name}`}>
                    {(close) => (
                      <ActionForm
                        label="Save account"
                        success="Account saved."
                        onSaved={close}
                        action={async (data) => {
                          const admin =
                            own || (advanced ? data.get("admin") === "on" : account.admin);
                          await api.request(`/api/v1/accounts/${account.id}`, "PATCH", {
                            name: String(data.get("name") ?? "").trim(),
                            ...roles(own ? "adult" : (data.get("type") as AccountType), admin),
                          });
                          await refresh();
                        }}
                      >
                        <label>
                          Name
                          <input
                            name="name"
                            required
                            maxLength={64}
                            defaultValue={account.name}
                            autoComplete="off"
                          />
                        </label>
                        {!own && <TypeField value={accountType(account)} />}
                        {advanced && !own && (
                          <label>
                            <input name="admin" type="checkbox" defaultChecked={account.admin} />
                            Administrator
                          </label>
                        )}
                      </ActionForm>
                    )}
                  </ActionDialog>
                  {!own && (
                    <ActionDialog
                      label="Reset password"
                      icon="lock"
                      title={`Reset password for ${account.name}`}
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
                  {!own && account.pin && (
                    <button
                      className="button-with-icon"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await api.request(`/api/v1/accounts/${account.id}/pin`, "DELETE");
                          await refresh();
                        })
                      }
                    >
                      <Icon name="unlock" />
                      Remove PIN
                    </button>
                  )}
                  {!own && (
                    <button
                      className="button-with-icon"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          if (
                            !(await confirm(
                              `${account.name} will be deleted. Their requests move to you.`,
                              "Delete account",
                            ))
                          )
                            return;
                          await auth_delete_account(api, { id: account.id });
                          await refresh();
                        })
                      }
                    >
                      <Icon name="trash" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
              <LibraryAccess
                account={account}
                libraries={libraries}
                busy={busy}
                grant={(library, allow) => {
                  setBusy(true);
                  return run(async () => {
                    try {
                      await grant(library, account.id, allow);
                      await refresh();
                    } finally {
                      setBusy(false);
                    }
                  });
                }}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
