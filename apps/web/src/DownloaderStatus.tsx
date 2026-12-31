import type { components } from "@foxytail/contracts";
import { Icon } from "./Icon";

type Settings = components["schemas"]["DownloaderSettings"];

const states: Record<Settings["state"], string> = {
  unconfigured: "Not set up",
  connecting: "Connecting",
  ready: "Connected",
  failed: "Connection failed",
};

const vpnNames: Record<Settings["vpn"], string> = {
  none: "",
  nordvpn: "NordVPN",
  wireguard: "WireGuard",
};

export function DownloaderStatus({
  settings,
  speed,
  remaining,
  busy,
  onReconnect,
  onConfigure,
}: {
  settings: Settings;
  speed: string | null;
  remaining: string | null;
  busy: boolean;
  onReconnect: () => void;
  onConfigure: () => void;
}) {
  return (
    <div className="downloader-status" data-state={settings.state}>
      <div className="downloader-status-body">
        <div className="downloader-status-line" role="status">
          <span className="downloader-status-state">{states[settings.state]}</span>
          {settings.vpn !== "none" && (
            <span className="downloader-status-chip">
              <Icon name="lock" />
              <span className="downloader-status-vpn">
                {settings.publicAddress
                  ? `${vpnNames[settings.vpn]} · ${settings.publicAddress}`
                  : vpnNames[settings.vpn]}
              </span>
            </span>
          )}
          {speed && (
            <span className="downloader-status-chip">
              <Icon name="arrowDown" />
              {speed}
            </span>
          )}
          {remaining && (
            <span className="downloader-status-chip">
              <Icon name="clock" />
              {remaining} left
            </span>
          )}
        </div>
        {settings.message && <p className="downloader-status-message">{settings.message}</p>}
      </div>
      <div className="downloader-status-actions">
        {settings.state === "failed" && (
          <button type="button" disabled={busy} onClick={onReconnect}>
            Reconnect
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label="Downloader settings"
          title="Downloader settings"
          onClick={onConfigure}
        >
          <Icon name="settings" />
        </button>
      </div>
    </div>
  );
}
