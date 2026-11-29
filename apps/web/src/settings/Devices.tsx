import type { Api } from "@foxytail/sdk";
import type { Device, Identity } from "@foxytail/contracts";
import { useCallback, useEffect, useState } from "react";
import { DeviceApproval } from "../DeviceApproval";
import { DeviceInvitation } from "../DeviceInvitation";
import { PairingAdministrationPanel } from "../PairingAdministration";
import { useConfirm } from "../Confirmation";
import { ActionDialog } from "../ActionDialog";
import { Icon } from "../Icon";
import { Advanced } from "./advanced";
import { ApiTokenCreation } from "./ApiTokenCreation";
import { DeviceRow } from "./DeviceRow";
import { DeviceConfiguration } from "./DeviceConfiguration";
import { RemoteDeviceSettings } from "./RemoteDeviceSettings";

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
  const own = (device: Device) => !device.shared && device.account_id === identity.account_id;
  const apiTokens = activeDevices.filter((device) => device.api_token);
  const signedInDevices = activeDevices.filter((device) => !device.api_token);
  const ownDevices = signedInDevices.filter(own);
  const householdDevices = signedInDevices.filter((device) => !own(device));
  const otherDevices = ownDevices.filter((device) => !device.current);
  async function revokeDevices(targets: Device[]) {
    const message =
      targets.length > 1
        ? `${targets.length} other devices will be signed out and will need to reconnect. This device will stay signed in.`
        : targets[0]!.api_token
          ? `Apps using ${targets[0]!.name} lose access immediately.`
          : `${targets[0]!.name} will be signed out and will need to reconnect.`;
    const title =
      targets.length > 1
        ? "Revoke other devices"
        : targets[0]!.api_token
          ? "Revoke token"
          : "Revoke device";
    if (!(await confirm(message, title))) return;
    setRevoking(true);
    await run(async () => {
      try {
        for (const device of targets) await api.request(`/api/v1/devices/${device.id}`, "DELETE");
      } finally {
        try {
          await refresh();
        } finally {
          setRevoking(false);
        }
      }
    });
  }
  const deviceList = (entries: Device[]) => (
    <ul className="device-list">
      {entries.map((device) => (
        <DeviceRow
          key={device.id}
          device={device}
          busy={revoking}
          revoke={() => void revokeDevices([device])}
          actions={
            identity.admin &&
            device.device &&
            !device.current && (
              <>
                {device.settings && (
                  <ActionDialog label="Settings" title={`${device.name} settings`}>
                    {() => <RemoteDeviceSettings api={api} device={device} />}
                  </ActionDialog>
                )}
                <ActionDialog label="Edit" title={`Edit ${device.name}`}>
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
    <>
      <section className="settings-list">
        <div className="section-heading">
          <h2 className="settings-page-title">Devices</h2>
          <ActionDialog label="Pair device" icon="plus">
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
          <button
            className="icon-button"
            aria-label="Refresh devices"
            disabled={approving || revoking}
            onClick={() => void run(refresh)}
          >
            <Icon name="refresh" />
          </button>
        </div>
        {otherDevices.length > 1 && (
          <div className="device-actions">
            <button
              className="danger"
              disabled={revoking}
              onClick={() => void revokeDevices(otherDevices)}
            >
              Revoke other devices
            </button>
          </div>
        )}
        {deviceList(ownDevices)}
      </section>
      {householdDevices.length > 0 && (
        <section className="settings-list">
          <h2 className="settings-page-title">Household devices</h2>
          {deviceList(householdDevices)}
        </section>
      )}
      <section className="settings-list">
        <div className="section-heading">
          <h2 className="settings-page-title">API tokens</h2>
          <ActionDialog label="Create token" title="Create API token" icon="plus">
            {() => <ApiTokenCreation api={api} onCreated={refresh} />}
          </ActionDialog>
        </div>
        {apiTokens.length > 0 && deviceList(apiTokens)}
      </section>
      {identity.admin && (
        <Advanced>
          <PairingAdministrationPanel api={api} run={run} onBusyChange={setPairingBusy} />
        </Advanced>
      )}
    </>
  );
}
