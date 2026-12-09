import {
  auth_clear_account_pin,
  auth_delete_account,
  auth_update_account,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { ActionForm } from "../ActionForm";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { IdentityFields, RoleFields, formRoles } from "./AccountFields";
import { ProfilePhoto } from "./ProfilePhoto";

type Account = components["schemas"]["Account"];
type Run = (work: () => Promise<void>) => Promise<void>;

function AccountActions({
  api,
  account,
  refresh,
  run,
  close,
}: {
  api: Api;
  account: Account;
  refresh: () => Promise<void>;
  run: Run;
  close: () => void;
}) {
  const confirm = useConfirm();
  return (
    <div className="user-editor-actions">
      {account.pin && (
        <button
          type="button"
          className="button-with-icon"
          onClick={() =>
            void run(async () => {
              await auth_clear_account_pin(api, { id: account.id });
              await refresh();
            })
          }
        >
          <Icon name="unlock" />
          Remove PIN
        </button>
      )}
      <button
        type="button"
        className="button-with-icon danger"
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
            close();
            await refresh();
          })
        }
      >
        <Icon name="trash" />
        Delete account
      </button>
    </div>
  );
}

export function UserEditor({
  api,
  account,
  own,
  refresh,
  run,
  close,
}: {
  api: Api;
  account: Account;
  own: boolean;
  refresh: () => Promise<void>;
  run: Run;
  close: () => void;
}) {
  return (
    <Modal title={account.name} onClose={close}>
      <ProfilePhoto api={api} name={account.name} account={account} run={run} onChange={refresh} />
      <ActionForm
        label="Save"
        success="Saved."
        requireChanges
        onSaved={close}
        action={async (data) => {
          await auth_update_account(
            api,
            { id: account.id },
            {
              name: String(data.get("name")).trim(),
              ...(own ? {} : formRoles(data)),
            },
          );
          await refresh();
        }}
      >
        <IdentityFields account={account} />
        {!own && <RoleFields account={account} />}
      </ActionForm>
      {!own && (
        <AccountActions api={api} account={account} refresh={refresh} run={run} close={close} />
      )}
    </Modal>
  );
}
