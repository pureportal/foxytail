import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { delete_integration, set_integration_enabled, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { IntegrationCheck, message } from "@foxytail/features";
import { useConfirm } from "../Confirmation";
import { ErrorNotice } from "../ErrorNotice";
import { Icon } from "../Icon";
import { StableLabel } from "../StableLabel";
import "./setting-row.css";
import "./integration-row.css";

type Status = "testing" | "connected" | "failed";

const statusLabels: Record<Status, string> = {
  testing: "Testing…",
  connected: "Connected",
  failed: "Not connected",
};

export function IntegrationRow({
  api,
  integration,
  run,
  refresh,
  detail,
  removable = false,
  actions,
}: {
  api: Api;
  integration: Integration;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  detail: string;
  removable?: boolean;
  actions?: ReactNode;
}) {
  const confirm = useConfirm();
  const check = useMemo(
    () => new IntegrationCheck(api, integration.id, integration.kind),
    [api, integration.id, integration.kind, integration.enabled, integration.baseUrl],
  );
  const state = useSyncExternalStore(check.subscribe, check.getSnapshot);
  const [outcome, setOutcome] = useState<{
    check: IntegrationCheck;
    failure: string | null;
  } | null>(null);
  const current = outcome?.check === check ? outcome : null;
  const [enabledDraft, setEnabledDraft] = useState<boolean | null>(null);
  const enabled = enabledDraft ?? integration.enabled;
  useEffect(() => () => check.clear(), [check]);
  const test = () => {
    setOutcome(null);
    check.test().then(
      (diagnostic) => diagnostic && setOutcome({ check, failure: null }),
      (error) => setOutcome({ check, failure: message(error) }),
    );
  };
  const cancel = () =>
    void run(async () => {
      if (await check.cancel()) setOutcome({ check, failure: null });
    });
  const toggle = (enabled: boolean) => {
    setEnabledDraft(enabled);
    void run(async () => {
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
  const status: Status | null = !integration.enabled
    ? null
    : state.running
      ? "testing"
      : current && (current.failure === null ? "connected" : "failed");
  return (
    <li className="setting-row integration-row">
      <div className="setting-row-text">
        <div className="integration-name">
          <h3>{integration.name}</h3>
          {status && (
            <span role="status" data-status={status}>
              {statusLabels[status]}
            </span>
          )}
        </div>
        <p>{detail}</p>
      </div>
      <div className="setting-row-control">
        {integration.enabled && (
          <button disabled={state.cancelling} onClick={state.running ? cancel : test}>
            <StableLabel
              value={
                state.cancelling ? "Cancelling…" : state.running ? "Cancel test" : "Test connection"
              }
              options={["Test connection", "Cancel test", "Cancelling…"]}
            />
          </button>
        )}
        {actions}
        {removable && (
          <button
            className="icon-button"
            aria-label={`Remove ${integration.name}`}
            onClick={() => void remove()}
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
      <input
        type="checkbox"
        role="switch"
        aria-label={integration.name}
        checked={enabled}
        disabled={enabledDraft !== null}
        onChange={(event) => toggle(event.target.checked)}
      />
      {status === "failed" && <ErrorNotice message={current!.failure!} />}
    </li>
  );
}
