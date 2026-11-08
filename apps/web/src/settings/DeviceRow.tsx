import type { Device } from "@foxytail/contracts";
import { Icon } from "../Icon";
import { deviceClient } from "./deviceDetails";

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function DeviceRow({
  device,
  busy,
  revoke,
}: {
  device: Device;
  busy: boolean;
  revoke: () => void;
}) {
  const { browser, version, os } = deviceClient(device.user_agent);
  const client = [browser, os].filter(Boolean).join(" on ");
  const name = !device.device && device.name === "Browser" && client ? client : device.name;
  return (
    <li>
      <Icon name="devices" />
      <div className="device-name">
        <strong>{name}</strong>
        <span>{device.current ? "This device" : `Last active ${dateTime(device.last_seen)}`}</span>
        <span>
          {device.username}
          {device.profile_name !== device.username && ` · ${device.profile_name}`}
        </span>
        <details className="device-details">
          <summary>Details</summary>
          <dl>
            {browser && (
              <>
                <dt>Browser</dt>
                <dd>
                  {browser} {version}
                </dd>
              </>
            )}
            {os && (
              <>
                <dt>Operating system</dt>
                <dd>{os}</dd>
              </>
            )}
            <dt>Account</dt>
            <dd>{device.username}</dd>
            <dt>Profile</dt>
            <dd>{device.profile_name}</dd>
            <dt>Access</dt>
            <dd>{device.administration ? "Administrator" : "Standard"}</dd>
            <dt>Connection</dt>
            <dd>
              {device.temporary ? "Signed in once" : device.device ? "Paired device" : "Browser"}
            </dd>
            {device.created_at && (
              <>
                <dt>Signed in</dt>
                <dd>{dateTime(device.created_at)}</dd>
              </>
            )}
            {device.current && (
              <>
                <dt>Last active</dt>
                <dd>{dateTime(device.last_seen)}</dd>
              </>
            )}
            <dt>Expires</dt>
            <dd>{dateTime(device.expires_at)}</dd>
            {device.user_agent && (
              <>
                <dt>User agent</dt>
                <dd>{device.user_agent}</dd>
              </>
            )}
          </dl>
        </details>
      </div>
      {!device.current && (
        <button className="danger" disabled={busy} onClick={revoke}>
          Revoke device
        </button>
      )}
    </li>
  );
}
