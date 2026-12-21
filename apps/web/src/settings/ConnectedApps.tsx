import { SCOPE_TEXT, SCOPES, type Scope } from "@pureportal/catalog";
import { list_connected_app_audit_records, type Api } from "@foxytail/sdk";
import { useCallback, useEffect, useState } from "react";
import { authClient } from "../auth/AuthKit";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import { ConnectedAppActivity, recentAlerts, type AuditPage } from "./ConnectedAppActivity";

type ConnectedApp = Awaited<ReturnType<typeof authClient.connectedApps>>[number];

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const known = (scope: string): scope is Scope => (SCOPES as readonly string[]).includes(scope);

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
    const listed = await authClient.connectedApps();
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
              <span>
                {app.scopes
                  .map((scope) => (known(scope) ? SCOPE_TEXT[scope].en.label : scope))
                  .join(", ")}
              </span>
              <span>
                {app.lastUsedAt
                  ? `Last active ${dateTime(app.lastUsedAt)}`
                  : `Connected ${dateTime(app.createdAt)}`}
              </span>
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
