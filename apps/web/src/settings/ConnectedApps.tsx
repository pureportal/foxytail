import { SCOPE_TEXT, SCOPES, type Scope } from "@pureportal/catalog";
import { useCallback, useEffect, useState } from "react";
import { authClient } from "../auth/AuthKit";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";

type ConnectedApp = Awaited<ReturnType<typeof authClient.connectedApps>>[number];

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const known = (scope: string): scope is Scope => (SCOPES as readonly string[]).includes(scope);

export function ConnectedApps({ run }: { run: (work: () => Promise<void>) => Promise<void> }) {
  const confirm = useConfirm();
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => setApps(await authClient.connectedApps()), []);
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
            </div>
            <button className="danger" disabled={busy} onClick={() => void disconnect(app)}>
              Disconnect
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
