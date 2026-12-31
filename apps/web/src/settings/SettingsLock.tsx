import type { Identity } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { PinForm } from "../approval/PinForm";
import { Icon } from "../Icon";

export function SettingsLock({
  api,
  identity,
  onIdentity,
}: {
  api: Api;
  identity: Identity;
  onIdentity: (identity: Identity) => void;
}) {
  return (
    <section className="settings-lock">
      <Icon name="lock" />
      <h1>Settings</h1>
      <PinForm api={api} identity={identity} label="Unlock" onApproved={onIdentity} />
    </section>
  );
}
