import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { IntegrationCheck, integrationUrl, type IntegrationDiagnostic } from "@foxytail/features";
import { useConfirm } from "./Confirmation";
import { ActionDialog } from "./ActionDialog";
import { ActionForm } from "./ActionForm";
import { IntegrationFields, downloadFolders } from "./IntegrationFields";

export function IntegrationRow({
  api,
  integration,
  run,
  refresh,
}: {
  api: Api;
  integration: Integration;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const confirm = useConfirm();
  const check = useMemo(
    () => new IntegrationCheck(api, integration.id, integration.kind),
    [api, integration.id, integration.kind, integration.enabled],
  );
  const active = useRef(check);
  active.current = check;
  const state = useSyncExternalStore(check.subscribe, check.getSnapshot);
  const [result, setResult] = useState<IntegrationDiagnostic | null>(null);
  useEffect(() => () => check.clear(), [check]);
  return (
    <li>
      <span>{integration.name}</span>
      {integration.kind === "sabnzbd" && !integration.can_import && (
        <span className="warning-text">Completed folder not reachable from this server</span>
      )}
      <ActionDialog label="Edit" icon="edit" title={`Edit ${integration.name}`}>
        {(close) => (
          <ActionForm
            label="Save integration"
            success="Integration saved."
            onSaved={close}
            action={async (data) => {
              const secret = String(data.get("secret") ?? "");
              await api.request(`/api/v1/integrations/${integration.id}`, "PUT", {
                name: data.get("name"),
                base_url: integrationUrl(String(data.get("url") ?? ""), integration.kind),
                ...(secret ? { secret } : {}),
                options:
                  integration.kind === "sabnzbd" ? { download_path: downloadFolders(data) } : {},
              });
              check.clear();
              setResult(null);
              await refresh();
            }}
          >
            <IntegrationFields kind={integration.kind} integration={integration} />
          </ActionForm>
        )}
      </ActionDialog>
      <button
        disabled={!integration.enabled || state.running}
        onClick={() =>
          void run(async () => {
            setResult(null);
            const result = await check.test();
            if (active.current === check) setResult(result);
          })
        }
      >
        {state.running ? "Testing…" : "Test integration"}
      </button>
      {state.running && (
        <button
          disabled={state.cancelling}
          onClick={() =>
            void run(async () => {
              const completed = await check.cancel();
              if (active.current === check && completed) setResult(completed);
            })
          }
        >
          {state.cancelling ? "Cancelling…" : "Cancel test"}
        </button>
      )}
      {result && integration.enabled && (
        <p role="status">
          {result.provider === "sabnzbd" ? `Connected · SABnzbd ${result.version}` : "Connected"}
        </p>
      )}
      <button
        onClick={async () => {
          if (
            integration.enabled &&
            integration.kind === "sabnzbd" &&
            !(await confirm("Downloads already submitted will continue.", "Disable integration"))
          )
            return;
          void run(async () => {
            await api.request(`/api/v1/integrations/${integration.id}`, "PATCH", {
              enabled: !integration.enabled,
            });
            check.clear();
            setResult(null);
            await refresh();
          });
        }}
      >
        {integration.enabled ? "Disable integration" : "Enable integration"}
      </button>
    </li>
  );
}
