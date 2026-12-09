import { useState } from "react";
import { auth_create_account, type Api } from "@foxytail/sdk";
import type { Identity, components } from "@foxytail/contracts";
import { accountSummary } from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { ViewerAvatar } from "../ViewerAvatar";
import { IdentityFields, RoleFields, formRoles } from "./AccountFields";
import { isWindows } from "../native";
import { SignInProviders } from "./SignInProviders";
import { UserEditor } from "./UserEditor";
import "./users.css";

type Account = components["schemas"]["Account"];

function CreateAccount({
  api,
  refresh,
  onSaved,
}: {
  api: Api;
  refresh: () => Promise<void>;
  onSaved: () => void;
}) {
  return (
    <ActionForm
      label="Create account"
      success="Account created."
      reset
      onSaved={onSaved}
      action={async (data) => {
        await auth_create_account(api, {
          name: String(data.get("name")).trim(),
          ...formRoles(data),
        });
        await refresh();
      }}
    >
      <IdentityFields />
      <RoleFields />
    </ActionForm>
  );
}

export function UserSettings({
  api,
  identity,
  accounts,
  refresh,
  run,
}: {
  api: Api;
  identity: Identity;
  accounts: Account[];
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const edited = accounts.find((account) => account.id === editing);
  return (
    <section className="settings-list">
      <div className="section-heading">
        <h2 className="settings-page-title">Users</h2>
        <ActionDialog label="Create account" icon="plus" primary>
          {(close) => <CreateAccount api={api} refresh={refresh} onSaved={close} />}
        </ActionDialog>
      </div>
      <ul className="user-list">
        {accounts.map((account) => (
          <li key={account.id}>
            <button
              type="button"
              className="user-card"
              aria-haspopup="dialog"
              aria-label={`Edit ${account.name}`}
              onClick={() => setEditing(account.id)}
            >
              <ViewerAvatar name={account.name} avatar={account.avatar} />
              <span className="user-card-text">
                <strong>{account.name}</strong>
                <span>{accountSummary(account, account.id === identity.account_id)}</span>
              </span>
              <Icon name="edit" />
            </button>
          </li>
        ))}
      </ul>
      {edited && (
        <UserEditor
          key={edited.id}
          api={api}
          account={edited}
          own={edited.id === identity.account_id}
          refresh={refresh}
          run={run}
          close={() => setEditing(null)}
        />
      )}
      {!isWindows() && <SignInProviders api={api} run={run} />}
    </section>
  );
}
