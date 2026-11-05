import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { ActionForm } from "../ActionForm";
import { Spinner } from "../Spinner";
import "./native-downloader.css";

type Settings = components["schemas"]["NativeDownloaderSettings"];

export function NativeDownloader({
  api,
  id,
  run,
  onSaved,
}: {
  api: Api;
  id: string;
  run: (work: () => Promise<void>) => Promise<void>;
  onSaved: () => void;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void run(async () => {
      try {
        const value = await api.request<Settings>(`/api/v1/integrations/${id}/native-settings`);
        if (active) setSettings(value);
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [api, id, run, attempt]);
  if (loading) return <Spinner label="Loading downloader settings" />;
  if (!settings) return <button onClick={() => setAttempt((value) => value + 1)}>Retry</button>;
  if (!settings.editable) return <p>This downloader’s settings are managed on its server.</p>;
  return (
    <ActionForm
      label="Save and restart downloader"
      success="Saved."
      onSaved={onSaved}
      action={async (data) => {
        const password = String(data.get("password") ?? "");
        await api.request(`/api/v1/integrations/${id}/native-settings`, "PUT", {
          host: String(data.get("host") ?? "").trim(),
          port: Number(data.get("port")),
          username: String(data.get("username") ?? ""),
          ...(password ? { password } : {}),
          connections: Number(data.get("connections")),
          tls: data.get("tls") === "on",
          indexer_hosts: String(data.get("indexers") ?? "")
            .split(/[\n,]/)
            .map((host) => host.trim())
            .filter(Boolean),
        });
      }}
    >
      <dl>
        <dt>VPN</dt>
        <dd>
          {settings.vpn_required ? (settings.vpn_connected ? "Connected" : "Disconnected") : "Off"}
        </dd>
      </dl>
      <div className="native-downloader-fields">
        <label>
          Hostname
          <input
            name="host"
            required
            maxLength={253}
            autoComplete="off"
            spellCheck={false}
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
        <label className="native-downloader-tls">
          <input name="tls" type="checkbox" defaultChecked={settings.tls} />
          TLS
        </label>
      </div>
      <label>
        Allowed indexer hosts
        <textarea
          name="indexers"
          rows={3}
          spellCheck={false}
          defaultValue={settings.indexer_hosts.join("\n")}
        />
      </label>
    </ActionForm>
  );
}
