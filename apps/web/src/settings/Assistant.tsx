import { useCallback, useEffect, useState } from "react";
import { ai_activate, ai_autopilot, ai_disconnect, ai_overview, type Api } from "@foxytail/sdk";
import {
  assistantConnectionError,
  assistantConnectionLabel,
  assistantConnectionStatus,
  assistantProviderNames,
  assistantRecommendedLabel,
  type AssistantConnection as Connection,
  type AssistantOverview as Overview,
} from "@foxytail/features";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import { AssistantConnect } from "./AssistantConnect";
import { AssistantHistory } from "./AssistantHistory";
import { VoiceInput } from "./VoiceInput";
import "./assistant.css";

type Run = (work: () => Promise<void>) => Promise<void>;

function ConnectionCard({
  api,
  run,
  refresh,
  connection,
  first,
  resume,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  connection: Connection;
  first: boolean;
  resume: () => void;
}) {
  const confirm = useConfirm();
  const name = assistantProviderNames[connection.provider];
  const choose = (model: string | null) =>
    void run(async () => {
      await ai_activate(api, { connection: connection.id, model });
      await refresh();
    });
  const disconnect = async () => {
    if (!(await confirm(`${name} will be disconnected.`, "Disconnect"))) return;
    await run(async () => {
      await ai_disconnect(api, { id: connection.id });
      await refresh();
    });
  };
  return (
    <li className="assistant-connection" data-status={assistantConnectionStatus(connection)}>
      <div className="assistant-connection-header">
        <span className="assistant-connection-name">{name}</span>
        <span className="integration-state" role="status">
          {assistantConnectionLabel(connection)}
        </span>
        {!first && connection.state === "ready" && (
          <button type="button" onClick={() => choose(connection.model ?? null)}>
            Use first
          </button>
        )}
        {connection.state !== "ready" && (
          <button type="button" onClick={resume}>
            {connection.state === "failed" ? "Try again" : "Continue"}
          </button>
        )}
        <button
          type="button"
          className="icon-button integration-remove"
          aria-label={`Disconnect ${name}`}
          onClick={() => void disconnect()}
        >
          <Icon name="trash" />
        </button>
      </div>
      {connection.state === "failed" && (
        <p className="form-error" role="alert">
          {assistantConnectionError(connection)}
        </p>
      )}
      {first && connection.state === "ready" && connection.models.length > 0 && (
        <label className="assistant-model">
          Model
          <select
            value={connection.model ?? ""}
            onChange={(event) => choose(event.target.value || null)}
          >
            <option value="">{assistantRecommendedLabel(connection)}</option>
            {connection.models.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
        </label>
      )}
    </li>
  );
}

export function AssistantSettings({ api, run }: { api: Api; run: Run }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [stale, setStale] = useState(false);
  const [connecting, setConnecting] = useState<{ resume: Connection | null } | null>(null);
  const refresh = useCallback(async () => {
    setOverview(await ai_overview(api));
    setStale(false);
  }, [api]);
  const changing =
    overview?.speech.state === "downloading" ||
    overview?.connections.some((connection) => connection.state === "signing_in");
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    const timer = window.setInterval(
      () => void refresh().catch(() => setStale(true)),
      changing ? 1_500 : 15_000,
    );
    return () => window.clearInterval(timer);
  }, [refresh, changing]);
  const listed = overview?.connections;
  const firstReady = listed?.find((connection) => connection.state === "ready");
  return (
    <section className="settings-list" aria-busy={!overview}>
      <div className="assistant-header">
        <h2 className="settings-page-title">AI</h2>
        {overview && overview.connections.length > 0 && (
          <label className="switch-field">
            <input
              type="checkbox"
              role="switch"
              checked={overview.autopilot}
              onChange={(event) =>
                void run(async () => {
                  await ai_autopilot(api, { enabled: event.target.checked });
                  await refresh();
                })
              }
            />
            Autopilot
          </label>
        )}
      </div>
      {stale && (
        <p className="form-error" role="alert">
          Status could not be refreshed.
        </p>
      )}
      {overview && (
        <>
          {listed && listed.length > 0 && (
            <ul className="integration-card assistant-connections">
              {listed.map((connection) => (
                <ConnectionCard
                  key={connection.id}
                  api={api}
                  run={run}
                  refresh={refresh}
                  connection={connection}
                  first={connection.id === firstReady?.id}
                  resume={() => setConnecting({ resume: connection })}
                />
              ))}
            </ul>
          )}
          <button
            type="button"
            className="primary button-with-icon assistant-connect-button"
            onClick={() => setConnecting({ resume: null })}
          >
            <Icon name="plus" />
            Connect AI
          </button>
          {connecting && (
            <AssistantConnect
              api={api}
              overview={overview}
              resume={connecting.resume}
              refresh={refresh}
              onClose={() => {
                setConnecting(null);
                void refresh().catch(() => setStale(true));
              }}
            />
          )}
          {overview.connections.length > 0 && (
            <VoiceInput api={api} run={run} status={overview.speech} refresh={refresh} />
          )}
          {overview.connections.length > 0 && <AssistantHistory api={api} />}
        </>
      )}
    </section>
  );
}
