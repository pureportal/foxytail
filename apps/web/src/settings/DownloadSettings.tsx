import { useCallback, useEffect, useState } from "react";
import { downloader_reconnect, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { ActionForm } from "../ActionForm";
import { Spinner } from "../Spinner";
import { Icon } from "../Icon";
import "./download-settings.css";

type Settings = components["schemas"]["DownloaderSettings"];
type Vpn = components["schemas"]["Vpn"];

const vpnChoices: [Vpn, string][] = [
  ["none", "None"],
  ["nordvpn", "NordVPN"],
  ["wireguard", "WireGuard"],
];

const states: Record<Settings["state"], string> = {
  unconfigured: "Not set up",
  connecting: "Connecting…",
  ready: "Connected",
  failed: "Connection failed",
};

const nordvpnCountries = [
  "AD",
  "AE",
  "AF",
  "AG",
  "AL",
  "AM",
  "AO",
  "AR",
  "AT",
  "AU",
  "AZ",
  "BA",
  "BB",
  "BD",
  "BE",
  "BF",
  "BG",
  "BH",
  "BJ",
  "BM",
  "BN",
  "BO",
  "BR",
  "BS",
  "BT",
  "BW",
  "BZ",
  "CA",
  "CH",
  "CL",
  "CO",
  "CR",
  "CV",
  "CY",
  "CZ",
  "DE",
  "DK",
  "DO",
  "DZ",
  "EC",
  "EE",
  "EG",
  "ES",
  "ET",
  "FI",
  "FJ",
  "FR",
  "GB",
  "GE",
  "GH",
  "GL",
  "GM",
  "GR",
  "GT",
  "GU",
  "GY",
  "HK",
  "HN",
  "HR",
  "HU",
  "ID",
  "IE",
  "IL",
  "IM",
  "IN",
  "IQ",
  "IS",
  "IT",
  "JE",
  "JM",
  "JO",
  "JP",
  "KE",
  "KG",
  "KH",
  "KM",
  "KR",
  "KW",
  "KY",
  "KZ",
  "LA",
  "LB",
  "LC",
  "LI",
  "LK",
  "LR",
  "LT",
  "LU",
  "LV",
  "LY",
  "MA",
  "MC",
  "MD",
  "ME",
  "MG",
  "MK",
  "MM",
  "MN",
  "MR",
  "MT",
  "MU",
  "MV",
  "MW",
  "MX",
  "MY",
  "MZ",
  "NG",
  "NL",
  "NO",
  "NP",
  "NZ",
  "PA",
  "PE",
  "PG",
  "PH",
  "PK",
  "PL",
  "PR",
  "PT",
  "PY",
  "QA",
  "RO",
  "RS",
  "SC",
  "SE",
  "SG",
  "SI",
  "SK",
  "SL",
  "SN",
  "SO",
  "SR",
  "SV",
  "TD",
  "TH",
  "TJ",
  "TN",
  "TR",
  "TT",
  "TW",
  "TZ",
  "UA",
  "US",
  "UY",
  "UZ",
  "VE",
  "VN",
  "YE",
  "ZA",
  "ZM",
];

function countryOptions() {
  const names = new Intl.DisplayNames(undefined, { type: "region" });
  return nordvpnCountries
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function VpnFields({ vpn, settings }: { vpn: Vpn; settings: Settings }) {
  const [config, setConfig] = useState("");
  const keep = settings.has_vpn_secret && settings.vpn === vpn;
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
          <select name="vpn_country" defaultValue={settings.vpn_country ?? ""}>
            <option value="">Fastest</option>
            {countryOptions().map((country) => (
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
    const value = await api.request<Settings>("/api/v1/downloader");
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
  if (!settings) return <Spinner label="Loading download settings" />;
  return (
    <section className="download-settings">
      <div className="download-settings-status">
        <p className="download-settings-state" data-state={settings.state} role="status">
          {states[settings.state]}
          {settings.public_address && settings.vpn !== "none" ? (
            <span>VPN address {settings.public_address}</span>
          ) : null}
          {settings.message ? <span>{settings.message}</span> : null}
        </p>
        {settings.state === "failed" && (
          <button
            type="button"
            onClick={() =>
              void run(async () => {
                await downloader_reconnect(api);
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
        success="Saved. Connecting…"
        onSaved={() => void load()}
        action={async (data) => {
          const password = String(data.get("password") ?? "");
          const secret = String(data.get("vpn_secret") ?? "").trim();
          const country = String(data.get("vpn_country") ?? "").trim();
          await api.request("/api/v1/downloader", "PUT", {
            host: String(data.get("host") ?? "").trim(),
            port: Number(data.get("port")),
            username: String(data.get("username") ?? "").trim(),
            ...(password ? { password } : {}),
            connections: Number(data.get("connections")),
            tls: true,
            vpn,
            ...(secret ? { vpn_secret: secret } : {}),
            ...(vpn === "nordvpn" && country ? { vpn_country: country } : {}),
          });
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
                required={!settings.has_password}
                maxLength={4096}
                autoComplete="new-password"
                placeholder={settings.has_password ? "Unchanged" : undefined}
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
            {vpnChoices.map(([value, label]) => (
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
    </section>
  );
}
