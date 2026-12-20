import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { delete_integration, set_integration_enabled, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { IntegrationCheck, message, type IntegrationDiagnostic } from "@foxytail/features";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";

export function IntegrationCard({
  api,
  integration,
  run,
  refresh,
  detail,
  testOnOpen = false,
  removable = true,
  actions,
  children,
}: {
  api: Api;
  integration: Integration;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  detail: string;
  testOnOpen?: boolean;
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
    if (testOnOpen && integration.enabled) test();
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
  const status = !integration.enabled
    ? "off"
    : state.running
      ? "checking"
      : current?.diagnostic
        ? "connected"
        : current?.failure
          ? "failed"
          : "unknown";
  return (
    <li className="integration-card" data-status={status}>
      <div className="integration-card-header">
        <div className="integration-card-title">
          <h3>{integration.name}</h3>
          <p>{detail}</p>
          {status === "checking" && <span className="integration-state">Checking…</span>}
          {status === "failed" && <span className="integration-state">Not connected</span>}
          {current?.diagnostic && status === "connected" && (
            <span className="integration-state" role="status">
              Connected
            </span>
          )}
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
      {status === "failed" && (
        <p className="form-error" role="alert">
          {current?.failure}
        </p>
      )}
      {children?.(current?.diagnostic ?? null)}
      {(actions || integration.enabled || removable) && (
        <div className="integration-card-actions">
          {actions}
          {integration.enabled && (
            <button disabled={state.running} onClick={test}>
              {state.running ? "Testing…" : "Test connection"}
            </button>
          )}
          {state.running && (
            <button
              disabled={state.cancelling}
              onClick={() =>
                void run(async () => {
                  const diagnostic = await check.cancel();
                  if (diagnostic) setOutcome({ check, diagnostic, failure: "" });
                })
              }
            >
              {state.cancelling ? "Cancelling…" : "Cancel test"}
            </button>
          )}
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
      )}
    </li>
  );
}
