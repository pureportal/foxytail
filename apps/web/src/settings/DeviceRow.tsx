import type { ReactNode } from "react";
import type { Device } from "@foxytail/contracts";
import { deviceClient } from "@foxytail/features";
import { Icon, type IconName } from "../Icon";

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const platformIcons: Record<NonNullable<Device["settings"]>, IconName> = {
  android: "phone",
  android_tv: "tv",
  windows: "computer",
};

function deviceIcon(device: Device, os: string | undefined): IconName {
  if (device.settings) return platformIcons[device.settings];
  if (os === "Android" || os === "iOS") return "phone";
  return os ? "computer" : "devices";
}

export function DeviceRow({
  device,
  owner,
  busy,
  revoke,
  actions,
}: {
  device: Device;
  owner?: string;
  busy: boolean;
  revoke: () => void;
  actions?: ReactNode;
}) {
  const { browser, version, os } = deviceClient(device.userAgent);
  const client = [browser, os].filter(Boolean).join(" on ");
  const name = !device.device && device.name === "Browser" && client ? client : device.name;
  const activity = device.current ? "This device" : `Last active ${dateTime(device.lastSeen)}`;
  return (
    <li>
      <Icon name={deviceIcon(device, os)} />
      <div className="device-name">
        <strong>{name}</strong>
        <span>{owner ? `${owner} · ${activity}` : activity}</span>
        {device.bufferLimited && (
          <span className="device-warning">
            <Icon name="warning" />
            Playback keeps pausing to buffer
          </span>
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
            <dd>{device.shared ? "Shared device" : device.device ? "Paired device" : "Browser"}</dd>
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
            <dd>{dateTime(device.expiresAt)}</dd>
          </dl>
        </details>
      </div>
      {!device.current && (
        <div className="device-actions">
          {actions}
          <button
            className="icon-button"
            aria-label="Revoke device"
            disabled={busy}
            onClick={revoke}
          >
            <Icon name="signOut" />
          </button>
        </div>
      )}
    </li>
  );
}
