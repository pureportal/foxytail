import { sign_out_device, type Api } from "@foxytail/sdk";
import type { Device, Identity } from "@foxytail/contracts";
import { useCallback, useEffect, useState } from "react";
import { DeviceApproval } from "../DeviceApproval";
import { DeviceInvitation } from "../DeviceInvitation";
import { PairingAdministrationPanel } from "../PairingAdministration";
import { useConfirm } from "../Confirmation";
import { ActionDialog } from "../ActionDialog";
import { Icon } from "../Icon";
import { Advanced } from "./advanced";
import { DeviceRow } from "./DeviceRow";
import { DeviceConfiguration } from "./DeviceConfiguration";
import { RemoteDeviceSettings } from "./RemoteDeviceSettings";
import { SettingsActions } from "./SettingsPage";
import "./devices.css";

export function DeviceSettings({
  api,
  identity,
  devices,
  refresh,
  run,
  onBusy,
}: {
  api: Api;
  identity: Identity;
  devices: Device[];
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  onBusy: (busy: boolean) => void;
}) {
  const confirm = useConfirm();
  const [approving, setApproving] = useState(false);
  const [invitationBusy, setInvitationBusy] = useState(false);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [revoking, setRevoking] = useState(false);
  useEffect(() => {
    onBusy(approving || invitationBusy || pairingBusy || revoking);
    return () => onBusy(false);
  }, [onBusy, approving, invitationBusy, pairingBusy, revoking]);
  const [code, setCode] = useState<string>();
  const [pairingMethod, setPairingMethod] = useState<"code" | "invitation">("code");
  const invitationCode = useCallback((value: string | undefined) => {
    setCode(value);
    if (value) setPairingMethod("code");
  }, []);
  const activeDevices = devices.filter((device) => !device.revoked);
  const own = (device: Device) => !device.shared && device.accountId === identity.accountId;
  const ownDevices = activeDevices.filter(own);
  const householdDevices = activeDevices.filter((device) => !own(device));
  const otherDevices = ownDevices.filter((device) => !device.current);
  async function revokeDevices(targets: Device[]) {
    const message =
      targets.length > 1
        ? `${targets.length} other devices will be signed out and will need to reconnect. This device will stay signed in.`
        : `${targets[0]!.name} will be signed out and will need to reconnect.`;
    const title = targets.length > 1 ? "Revoke other devices" : "Revoke device";
    if (!(await confirm(message, title))) return;
    setRevoking(true);
    await run(async () => {
      try {
        for (const device of targets) await sign_out_device(api, { id: device.id });
      } finally {
        try {
          await refresh();
        } finally {
          setRevoking(false);
        }
      }
    });
  }
  const deviceList = (entries: Device[], household = false) => (
    <ul className="device-list">
      {entries.map((device) => (
        <DeviceRow
          key={device.id}
          device={device}
          owner={household ? (device.shared ? "Shared" : device.profileName) : undefined}
          busy={revoking}
          revoke={() => void revokeDevices([device])}
          actions={
            identity.admin &&
            device.device && (
              <>
                {device.settings && (
                  <ActionDialog label="Settings" title={`${device.name} settings`} steady>
                    {() => <RemoteDeviceSettings api={api} device={device} />}
                  </ActionDialog>
                )}
                <ActionDialog
                  label="Edit"
                  title={`Edit ${device.name}`}
                  icon="edit"
                  iconOnly
                  steady="compact"
                >
                  {(close) => (
                    <DeviceConfiguration
                      api={api}
                      device={device}
                      close={close}
                      onSaved={refresh}
                    />
                  )}
                </ActionDialog>
              </>
            )
          }
        />
      ))}
    </ul>
  );
  return (
    <div className="settings-list">
      <SettingsActions>
        <button
          className="icon-button"
          aria-label="Refresh devices"
          disabled={approving || revoking}
          onClick={() => void run(refresh)}
        >
          <Icon name="refresh" />
        </button>
        <ActionDialog label="Pair device" icon="plus" primary steady>
          {() => (
            <div aria-busy={approving}>
              {identity.admin && (
                <nav className="view-tabs" aria-label="Pairing method">
                  <button
                    aria-current={pairingMethod === "code" ? "page" : undefined}
                    onClick={() => setPairingMethod("code")}
                  >
                    Device code
                  </button>
                  <button
                    aria-current={pairingMethod === "invitation" ? "page" : undefined}
                    onClick={() => setPairingMethod("invitation")}
                  >
                    Invitation
                  </button>
                </nav>
              )}
              {identity.admin && (
                <div hidden={pairingMethod !== "invitation"}>
                  <DeviceInvitation
                    api={api}
                    identity={identity}
                    onCode={invitationCode}
                    onBusyChange={setInvitationBusy}
                  />
                </div>
              )}
              <div hidden={identity.admin && pairingMethod !== "code"}>
                <DeviceApproval
                  initialCode={code}
                  onBusyChange={setApproving}
                  api={api}
                  identity={identity}
                  run={run}
                  onChanged={() => void run(refresh)}
                />
              </div>
            </div>
          )}
        </ActionDialog>
      </SettingsActions>
      <section>
        {(householdDevices.length > 0 || otherDevices.length > 1) && (
          <div className="settings-heading">
            <h3>Your devices</h3>
            {otherDevices.length > 1 && (
              <button disabled={revoking} onClick={() => void revokeDevices(otherDevices)}>
                Revoke other devices
              </button>
            )}
          </div>
        )}
        {deviceList(ownDevices)}
      </section>
      {householdDevices.length > 0 && (
        <section>
          <div className="settings-heading">
            <h3>Household devices</h3>
          </div>
          {deviceList(householdDevices, true)}
        </section>
      )}
      {identity.admin && (
        <Advanced>
          <PairingAdministrationPanel api={api} run={run} onBusyChange={setPairingBusy} />
        </Advanced>
      )}
    </div>
  );
}
