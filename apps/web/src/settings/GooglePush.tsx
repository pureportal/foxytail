import { useEffect, useState } from "react";
import {
  delete_google_push_setup,
  get_google_push_setup,
  update_google_push_setup,
  type Api,
} from "@foxytail/sdk";
import { useConfirm } from "../Confirmation";
import "./setting-row.css";

function FileField({
  label,
  disabled,
  onChange,
}: {
  label: string;
  disabled: boolean;
  onChange: (file: File | null) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="file"
        accept="application/json,.json"
        required
        disabled={disabled}
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
      />
    </label>
  );
}

export function GooglePushSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const confirm = useConfirm();
  const [project, setProject] = useState<string | null | undefined>(undefined);
  const [serviceAccount, setServiceAccount] = useState<File | null>(null);
  const [androidApp, setAndroidApp] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void run(async () => {
      const setup = await get_google_push_setup(api);
      if (current) setProject(setup.projectId ?? null);
    });
    return () => {
      current = false;
    };
  }, [api, run]);
  const work = (task: () => Promise<void>) => {
    setBusy(true);
    void run(task).finally(() => setBusy(false));
  };
  if (project === undefined) return null;
  if (project)
    return (
      <div className="setting-rows">
        <div className="setting-row">
          <div className="setting-row-text">
            <strong>Google push</strong>
            <span>Connected to {project}</span>
          </div>
          <div className="setting-row-control">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                work(async () => {
                  if (!(await confirm("Phones will check every 15 minutes instead.", "Disconnect")))
                    return;
                  await delete_google_push_setup(api);
                  setProject(null);
                })
              }
            >
              Disconnect
            </button>
          </div>
        </div>
      </div>
    );
  return (
    <section className="settings-section">
      <h3>Google push</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!serviceAccount || !androidApp) return;
          work(async () => {
            const setup = await update_google_push_setup(api, {
              serviceAccount: await serviceAccount.text(),
              androidApp: await androidApp.text(),
            });
            setProject(setup.projectId ?? null);
          });
        }}
      >
        <p className="muted">
          Notifies phones immediately. Without it, they check every 15 minutes.
        </p>
        <div className="settings-fields">
          <FileField label="google-services.json" disabled={busy} onChange={setAndroidApp} />
          <FileField label="Service account key" disabled={busy} onChange={setServiceAccount} />
        </div>
        <div className="form-actions">
          <button className="primary" disabled={busy || !serviceAccount || !androidApp}>
            Connect
          </button>
        </div>
      </form>
    </section>
  );
}
