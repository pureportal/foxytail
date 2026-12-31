import { useCallback, useEffect, useState } from "react";
import {
  get_downloader_settings,
  reconnect_download_client,
  update_download_space,
  update_downloader_settings,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import {
  downloaderSpaceUpdate,
  downloaderUpdate,
  gigabytesOf,
  keepFreeGigabytes,
  nordvpnCountryOptions,
  vpnChoices,
} from "@foxytail/features";
import { ActionForm } from "../ActionForm";
import { PageSpinner } from "../Spinner";
import { Icon } from "../Icon";
import "./download-settings.css";

type Settings = components["schemas"]["DownloaderSettings"];
type Vpn = components["schemas"]["Vpn"];

const states: Record<Settings["state"], string> = {
  unconfigured: "Not set up",
  connecting: "Connecting…",
  ready: "Connected",
  failed: "Connection failed",
};

function VpnFields({ vpn, settings }: { vpn: Vpn; settings: Settings }) {
  const [config, setConfig] = useState("");
  const keep = settings.hasVpnSecret && settings.vpn === vpn;
  if (vpn === "nordvpn")
    return (
      <div className="download-settings-fields">
        <label>
          Access token
          <input
            name="vpn_secret"
            type="password"
            required={!keep}
            maxLength={512}
            autoComplete="off"
            placeholder={keep ? "Unchanged" : undefined}
          />
        </label>
        <label>
          Country
          <select name="vpn_country" defaultValue={settings.vpnCountry ?? ""}>
            <option value="">Fastest</option>
            {nordvpnCountryOptions().map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
        </label>
      </div>
    );
  if (vpn === "wireguard")
    return (
      <div className="download-settings-config">
        <label>
          Configuration file
          <textarea
            name="vpn_secret"
            rows={8}
            required={!keep}
            spellCheck={false}
            placeholder={keep ? "Unchanged" : "[Interface]\nPrivateKey = …"}
            value={config}
            onChange={(event) => setConfig(event.target.value)}
          />
        </label>
        <label className="download-settings-file">
          <Icon name="upload" />
          Load .conf file
          <input
            type="file"
            accept=".conf,text/plain"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void file.text().then(setConfig);
              event.target.value = "";
            }}
          />
        </label>
      </div>
    );
  return null;
}

export function DownloadSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [vpn, setVpn] = useState<Vpn>("none");
  const load = useCallback(async () => {
    const value = await get_downloader_settings(api);
    setSettings(value);
    return value;
  }, [api]);
  useEffect(() => {
    void run(async () => {
      setVpn((await load()).vpn);
    });
  }, [load, run]);
  useEffect(() => {
    if (settings?.state !== "connecting") return;
    const timer = window.setTimeout(() => void load().catch(() => undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [load, settings]);
  if (!settings) return <PageSpinner label="Loading download settings" />;
  return (
    <div className="settings-list download-settings">
      <div className="settings-section download-settings-status">
        <p className="download-settings-state" data-state={settings.state} role="status">
          {states[settings.state]}
          <span className="reserved-line">
            {settings.message ||
              (settings.publicAddress && settings.vpn !== "none"
                ? `VPN address ${settings.publicAddress}`
                : null)}
          </span>
        </p>
        {settings.state === "failed" && (
          <button
            type="button"
            onClick={() =>
              void run(async () => {
                await reconnect_download_client(api);
                await load();
              })
            }
          >
            Reconnect
          </button>
        )}
      </div>
      <ActionForm
        label="Save"
        success="Saved"
        requireChanges
        onSaved={() => void load()}
        action={async (data) => {
          await update_downloader_settings(
            api,
            downloaderUpdate({
              host: String(data.get("host") ?? ""),
              port: Number(data.get("port")),
              username: String(data.get("username") ?? ""),
              password: String(data.get("password") ?? ""),
              connections: Number(data.get("connections")),
              vpn,
              vpnSecret: String(data.get("vpn_secret") ?? ""),
              vpnCountry: String(data.get("vpn_country") ?? ""),
            }),
          );
        }}
      >
        <fieldset>
          <legend>News server</legend>
          <div className="download-settings-fields">
            <label>
              Server
              <input
                name="host"
                required
                maxLength={253}
                autoComplete="off"
                spellCheck={false}
                placeholder="news.example.com"
                defaultValue={settings.host}
              />
            </label>
            <label>
              Port
              <input
                name="port"
                type="number"
                required
                min={1}
                max={65535}
                defaultValue={settings.port}
              />
            </label>
            <label>
              Username
              <input
                name="username"
                required
                maxLength={1024}
                autoComplete="off"
                defaultValue={settings.username}
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                required={!settings.hasPassword}
                maxLength={4096}
                autoComplete="new-password"
                placeholder={settings.hasPassword ? "Unchanged" : undefined}
              />
            </label>
            <label>
              Connections
              <input
                name="connections"
                type="number"
                required
                min={1}
                max={32}
                defaultValue={settings.connections}
              />
            </label>
          </div>
        </fieldset>
        <fieldset>
          <legend>VPN</legend>
          <div className="download-settings-vpn" role="radiogroup" aria-label="VPN">
            {vpnChoices.map(({ id: value, label }) => (
              <label key={value}>
                <input
                  type="radio"
                  name="vpn"
                  value={value}
                  checked={vpn === value}
                  onChange={() => setVpn(value)}
                />
                {label}
              </label>
            ))}
          </div>
          <VpnFields key={vpn} vpn={vpn} settings={settings} />
        </fieldset>
      </ActionForm>
      <ActionForm
        label="Save"
        success="Saved"
        requireChanges
        onSaved={() => void load()}
        action={async (data) => {
          await update_download_space(api, downloaderSpaceUpdate(Number(data.get("keep_free"))));
        }}
      >
        <fieldset>
          <legend>Disk space</legend>
          <div className="download-settings-fields">
            <label>
              Keep free (GB)
              <input
                name="keep_free"
                type="number"
                required
                min={keepFreeGigabytes.lowest}
                max={keepFreeGigabytes.highest}
                step={1}
                defaultValue={gigabytesOf(settings.keepFree)}
              />
            </label>
          </div>
        </fieldset>
      </ActionForm>
    </div>
  );
}
