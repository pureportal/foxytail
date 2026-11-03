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

const lastSeen = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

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
  useEffect(() => {
    onBusy(approving || invitationBusy || pairingBusy);
    return () => onBusy(false);
  }, [onBusy, approving, invitationBusy, pairingBusy]);
  const [code, setCode] = useState<string>();
  const [revoking, setRevoking] = useState(false);
  const [pairingMethod, setPairingMethod] = useState<"code" | "invitation">("code");
  const invitationCode = useCallback((value: string | undefined) => {
    setCode(value);
    if (value) setPairingMethod("code");
  }, []);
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
            disabled={approving}
            onClick={() => void run(refresh)}
          >
            <Icon name="refresh" />
          </button>
        </div>
        <ul className="device-list">
          {devices
            .filter((device) => !device.revoked)
            .map((device) => (
              <li key={device.id}>
                <Icon name="devices" />
                <div className="device-name">
                  <strong>{device.name}</strong>
                  <span>{device.current ? "This device" : lastSeen(device.last_seen)}</span>
                </div>
                {!device.current && (
                  <button
                    className="danger"
                    disabled={revoking}
                    onClick={() => {
                      void (async () => {
                        if (
                          !(await confirm(
                            `${device.name} will be signed out and will need to reconnect.`,
                            "Revoke device",
                          ))
                        )
                          return;
                        setRevoking(true);
                        await run(async () => {
                          try {
                            await api.request(`/api/v1/devices/${device.id}`, "DELETE");
                            await refresh();
                          } finally {
                            setRevoking(false);
                          }
                        });
                      })();
                    }}
                  >
                    Revoke device
                  </button>
                )}
              </li>
            ))}
        </ul>
      </section>
      {identity.admin && (
        <Advanced>
          <PairingAdministrationPanel api={api} run={run} onBusyChange={setPairingBusy} />
        </Advanced>
      )}
    </>
  );
}
