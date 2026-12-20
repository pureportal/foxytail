import type { ReactNode } from "react";
import type { Device } from "@foxytail/contracts";
import { deviceClient } from "@foxytail/features";
import { Icon } from "../Icon";

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function DeviceRow({
  device,
  busy,
  revoke,
  actions,
}: {
  device: Device;
  busy: boolean;
  revoke: () => void;
  actions?: ReactNode;
}) {
  const { browser, version, os } = deviceClient(device.userAgent);
  const client = [browser, os].filter(Boolean).join(" on ");
  const name = !device.device && device.name === "Browser" && client ? client : device.name;
  return (
    <li>
      <Icon name="devices" />
      <div className="device-name">
        <strong>{name}</strong>
        <span>
          {device.current
            ? "This device"
            : device.apiToken && device.lastSeen === device.createdAt
              ? "Never used"
              : `Last active ${dateTime(device.lastSeen)}`}
        </span>
        <span>{device.profileName}</span>
        {device.bufferLimited && (
          <span className="device-warning">Playback keeps pausing to buffer</span>
        )}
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
            <dt>Profile</dt>
            <dd>{device.profileName}</dd>
            <dt>Access</dt>
            <dd>{device.administration ? "Administrator" : "Standard"}</dd>
            <dt>Connection</dt>
            <dd>
              {device.apiToken
                ? "API token"
                : device.shared
                  ? "Shared device"
                  : device.device
                    ? "Paired device"
                    : "Browser"}
            </dd>
            {device.createdAt && (
              <>
                <dt>Signed in</dt>
                <dd>{dateTime(device.createdAt)}</dd>
              </>
            )}
            {device.current && (
              <>
                <dt>Last active</dt>
                <dd>{dateTime(device.lastSeen)}</dd>
              </>
            )}
            <dt>Expires</dt>
            <dd>{device.apiToken ? "Never" : dateTime(device.expiresAt)}</dd>
            {device.userAgent && (
              <>
                <dt>User agent</dt>
                <dd>{device.userAgent}</dd>
              </>
            )}
          </dl>
        </details>
      </div>
      {actions}
      {!device.current && (
        <button className="danger" disabled={busy} onClick={revoke}>
          {device.apiToken ? "Revoke token" : "Revoke device"}
        </button>
      )}
    </li>
  );
}
