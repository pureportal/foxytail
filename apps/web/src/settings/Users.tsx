import { useState } from "react";
import { auth_delete_account, type Api } from "@foxytail/sdk";
import type { Identity, components } from "@foxytail/contracts";
import { allowedAge, canLowerRating, canRaiseRating, childAge } from "@foxytail/features";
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

function accountRoles(data: FormData, admin: boolean) {
  const type = data.get("type") as AccountType;
  const child = !admin && type === "child";
  return {
    adult: admin || type === "adult",
    child,
    admin,
    birth_year: child ? Number(data.get("birth_year")) : null,
    rating_offset: child ? Number(data.get("rating_offset")) : 0,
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

function ChildFields({ account }: { account?: Account }) {
  const currentYear = new Date().getFullYear();
  const [birthYear, setBirthYear] = useState(account?.birth_year ?? currentYear - 8);
  const [offset, setOffset] = useState(account?.rating_offset ?? 0);
  const valid = birthYear >= 1900 && birthYear <= currentYear;
  return (
    <>
      <label>
        Birth year
        <input
          name="birth_year"
          type="number"
          min={1900}
          max={currentYear}
          required
          value={birthYear}
          onChange={(event) => setBirthYear(Number(event.target.value))}
        />
      </label>
      <input type="hidden" name="rating_offset" value={offset} />
      {valid && (
        <div className="age-rating" role="group" aria-label="Allowed ratings">
          <span>Allowed ratings</span>
          <div className="age-rating-stepper">
            <button
              type="button"
              className="icon-button"
              aria-label="Lower"
              disabled={!canLowerRating(birthYear, offset)}
              onClick={() => setOffset(offset - 1)}
            >
              <Icon name="minus" />
            </button>
            <output>{allowedAge(birthYear, offset)}+</output>
            <button
              type="button"
              className="icon-button"
              aria-label="Raise"
              disabled={!canRaiseRating(birthYear, offset)}
              onClick={() => setOffset(offset + 1)}
            >
              <Icon name="plus" />
            </button>
            {offset !== 0 && (
              <button type="button" onClick={() => setOffset(0)}>
                Match age {childAge(birthYear)}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function RoleFields({ account, admin }: { account?: Account; admin: boolean }) {
  const [type, setType] = useState<AccountType>(account ? accountType(account) : "standard");
  return (
    <>
      <label>
        Type
        <select
          name="type"
          value={type}
          onChange={(event) => setType(event.target.value as AccountType)}
        >
          {accountTypes.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {type === "child" && !admin && <ChildFields account={account} />}
    </>
  );
}

function AdminField({ admin, setAdmin }: { admin: boolean; setAdmin: (admin: boolean) => void }) {
  return (
    <label>
      <input
        name="admin"
        type="checkbox"
        checked={admin}
        onChange={(event) => setAdmin(event.target.checked)}
      />
      Administrator
    </label>
  );
}

function CreateAccount({
  api,
  passwordMinLength,
  refresh,
  onSaved,
}: {
  api: Api;
  passwordMinLength: number | null;
  refresh: () => Promise<void>;
  onSaved: () => void;
}) {
  const advanced = useAdvanced();
  const [admin, setAdmin] = useState(false);
  return (
    <ActionForm
      label="Create account"
      success="Account created."
      reset
      disabled={passwordMinLength === null}
      onSaved={onSaved}
      action={async (data) => {
        await api.request("/api/v1/accounts", "POST", {
          name: data.get("name"),
          username: data.get("username"),
          password: data.get("password"),
          ...accountRoles(data, admin),
        });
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
      <RoleFields admin={admin} />
      {advanced && <AdminField admin={admin} setAdmin={setAdmin} />}
    </ActionForm>
  );
}

function EditAccount({
  api,
  account,
  own,
  refresh,
  onSaved,
}: {
  api: Api;
  account: Account;
  own: boolean;
  refresh: () => Promise<void>;
  onSaved: () => void;
}) {
  const advanced = useAdvanced();
  const [admin, setAdmin] = useState(account.admin);
  return (
    <ActionForm
      label="Save account"
      success="Account saved."
      onSaved={onSaved}
      action={async (data) => {
        await api.request(`/api/v1/accounts/${account.id}`, "PATCH", {
          name: String(data.get("name") ?? "").trim(),
          ...(own ? { admin: true, adult: true, child: false } : accountRoles(data, admin)),
        });
        await refresh();
      }}
    >
      <label>
        Name
        <input name="name" required maxLength={64} defaultValue={account.name} autoComplete="off" />
      </label>
      {!own && <RoleFields account={account} admin={admin} />}
      {advanced && !own && <AdminField admin={admin} setAdmin={setAdmin} />}
    </ActionForm>
  );
}

export function UserSettings({
  api,
  identity,
  accounts,
  passwordMinLength,
  refresh,
  run,
}: {
  api: Api;
  identity: Identity;
  accounts: Account[];
  passwordMinLength: number | null;
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const confirm = useConfirm();
  return (
    <section className="settings-list">
      <div className="section-heading">
        <h2 className="settings-page-title">Users</h2>
        <ActionDialog label="Create account" icon="plus" primary>
          {(close) => (
            <CreateAccount
              api={api}
              passwordMinLength={passwordMinLength}
              refresh={refresh}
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
                      account.child
                        ? `Child · ${account.allowed_age ?? 0}+`
                        : account.adult && "Adult",
                      own && "You",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="account-card-actions">
                  <ActionDialog label="Edit" icon="edit" title={`Edit ${account.name}`}>
                    {(close) => (
                      <EditAccount
                        api={api}
                        account={account}
                        own={own}
                        refresh={refresh}
                        onSaved={close}
                      />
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
            </li>
          );
        })}
      </ul>
    </section>
  );
}
