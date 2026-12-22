import type { components } from "@foxytail/contracts";
import { SCOPE_TEXT } from "@pureportal/catalog";
import {
  allPages,
  list_connected_app_audit_records,
  list_connected_apps,
  type Api,
} from "@foxytail/sdk";
import { useCallback, useEffect, useState } from "react";
import { authClient } from "../auth/AuthKit";
import { trustLine } from "../auth/trust-line";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import { ConnectedAppActivity, recentAlerts, type AuditPage } from "./ConnectedAppActivity";

type ConnectedApp = components["schemas"]["ConnectedApp"];

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function origin(app: ConnectedApp) {
  if (app.kind === "personal_access_token") return "Access token";
  return app.trust ? trustLine(app.trust) : null;
}

function usage(app: ConnectedApp) {
  return [
    `Connected ${dateTime(app.createdAt)}`,
    app.lastUsedAt && `Last active ${dateTime(app.lastUsedAt)}`,
    `${app.toolCalls} tool ${app.toolCalls === 1 ? "call" : "calls"} in the last 30 days`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function ConnectedApps({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const confirm = useConfirm();
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [activity, setActivity] = useState<Record<string, AuditPage>>({});
  const [opened, setOpened] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const listed = await allPages((query) => list_connected_apps(api, query));
    const pages = await Promise.all(
      listed.map((app) => list_connected_app_audit_records(api, { id: app.id })),
    );
    setActivity(Object.fromEntries(listed.map((app, index) => [app.id, pages[index]!])));
    setApps(listed);
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [refresh, run]);
  async function disconnect(app: ConnectedApp) {
    if (!(await confirm(`${app.name} loses access to Foxytail immediately.`, "Disconnect app")))
      return;
    setBusy(true);
    await run(async () => {
      try {
        await authClient.revokeConnectedApp(app.kind, app.id);
        await refresh();
      } finally {
        setBusy(false);
      }
    });
  }
  return (
    <section className="settings-list">
      <h2 className="settings-page-title">Connected apps</h2>
      {apps?.length === 0 && <p className="muted">No connected apps</p>}
      <ul className="device-list">
        {apps?.map((app) => (
          <li key={`${app.kind}:${app.id}`}>
            <Icon name={app.kind === "oauth" ? "link" : "key"} />
            <div className="device-name">
              <strong>{app.name}</strong>
              {origin(app) && <span>{origin(app)}</span>}
              <span>{app.scopes.map((scope) => SCOPE_TEXT[scope].en.label).join(", ")}</span>
              <span>{usage(app)}</span>
              {recentAlerts(activity[app.id]).map((alert) => (
                <span key={alert} className="device-warning">
                  <Icon name="warning" />
                  {alert}
                </span>
              ))}
              {opened === app.id && activity[app.id] && (
                <ConnectedAppActivity api={api} id={app.id} page={activity[app.id]!} run={run} />
              )}
            </div>
            <button
              aria-expanded={opened === app.id}
              onClick={() => setOpened(opened === app.id ? null : app.id)}
            >
              Activity
            </button>
            <button className="danger" disabled={busy} onClick={() => void disconnect(app)}>
              Disconnect
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
