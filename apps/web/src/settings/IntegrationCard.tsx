import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { delete_integration, set_integration_enabled, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { IntegrationCheck, message, type IntegrationDiagnostic } from "@foxytail/features";
import { useConfirm } from "../Confirmation";
import { ErrorNotice } from "../ErrorNotice";
import { Icon } from "../Icon";
import { StableLabel } from "../StableLabel";

const stateLabels = { connected: "Connected", failed: "Not connected" };

export function IntegrationCard({
  api,
  integration,
  run,
  refresh,
  detail,
  removable = true,
  actions,
  children,
}: {
  api: Api;
  integration: Integration;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  detail: string;
  removable?: boolean;
  actions?: ReactNode;
  children?: (diagnostic: IntegrationDiagnostic | null) => ReactNode;
}) {
  const confirm = useConfirm();
  const check = useMemo(
    () => new IntegrationCheck(api, integration.id, integration.kind),
    [api, integration.id, integration.kind, integration.enabled, integration.baseUrl],
  );
  const state = useSyncExternalStore(check.subscribe, check.getSnapshot);
  const [outcome, setOutcome] = useState<{
    check: IntegrationCheck;
    diagnostic: IntegrationDiagnostic | null;
    failure: string;
  } | null>(null);
  const current = outcome?.check === check ? outcome : null;
  const [enabledDraft, setEnabledDraft] = useState<boolean | null>(null);
  const enabled = enabledDraft ?? integration.enabled;
  const test = () => {
    setOutcome(null);
    check.test().then(
      (diagnostic) => diagnostic && setOutcome({ check, diagnostic, failure: "" }),
      (error) => setOutcome({ check, diagnostic: null, failure: message(error) }),
    );
  };
  useEffect(() => {
    return () => check.clear();
  }, [check]);
  const toggle = async (enabled: boolean) => {
    setEnabledDraft(enabled);
    await run(async () => {
      try {
        await set_integration_enabled(api, { id: integration.id }, { enabled });
        await refresh();
      } finally {
        setEnabledDraft(null);
      }
    });
  };
  const remove = async () => {
    if (!(await confirm(`${integration.name} will be removed.`, "Remove"))) return;
    await run(async () => {
      await delete_integration(api, { id: integration.id });
      await refresh();
    });
  };
  const tested = current?.diagnostic ? "connected" : current?.failure ? "failed" : null;
  const status = integration.enabled && !state.running ? tested : null;
  return (
    <li className="integration-card" data-status={status ?? undefined}>
      <div className="integration-card-header">
        <div className="integration-card-title">
          <h3>{integration.name}</h3>
          <p>{detail}</p>
        </div>
        <label className="switch-field">
          <input
            type="checkbox"
            role="switch"
            checked={enabled}
            disabled={enabledDraft !== null}
            onChange={(event) => void toggle(event.target.checked)}
          />
          Enabled
        </label>
      </div>
      {children?.(current?.diagnostic ?? null)}
      <div className="integration-card-actions">
        {actions}
        <button
          className={integration.enabled ? undefined : "invisible"}
          disabled={state.running}
          onClick={test}
        >
          <StableLabel
            value={state.running ? "Testing…" : "Test connection"}
            options={["Test connection", "Testing…"]}
          />
        </button>
        <span className="stable-slot">
          <button
            data-shown={state.running || undefined}
            disabled={!state.running || state.cancelling}
            onClick={() =>
              void run(async () => {
                const diagnostic = await check.cancel();
                if (diagnostic) setOutcome({ check, diagnostic, failure: "" });
              })
            }
          >
            <StableLabel
              value={state.cancelling ? "Cancelling…" : "Cancel test"}
              options={["Cancel test", "Cancelling…"]}
            />
          </button>
          {status && (
            <span data-shown className="integration-state" role="status">
              {stateLabels[status]}
            </span>
          )}
        </span>
        {removable && (
          <button
            className="icon-button integration-remove"
            aria-label={`Remove ${integration.name}`}
            onClick={() => void remove()}
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
      {status === "failed" && <ErrorNotice message={current!.failure} />}
    </li>
  );
}
