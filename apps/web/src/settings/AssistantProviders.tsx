import { ai_activate, ai_disconnect, type Api } from "@foxytail/sdk";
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

type Run = (work: () => Promise<void>) => Promise<void>;

function ConnectionRow({
  api,
  run,
  refresh,
  overview,
  connection,
  first,
  resume,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  overview: Overview;
  connection: Connection;
  first: boolean;
  resume: () => void;
}) {
  const confirm = useConfirm();
  const name = assistantProviderNames[connection.provider];
  const provider = overview.providers.find((option) => option.provider === connection.provider);
  const ready = connection.state === "ready";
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
    <li
      className="assistant-connection"
      data-status={assistantConnectionStatus(connection)}
      data-first={(first && ready) || undefined}
    >
      <span className="assistant-connection-mark" aria-hidden="true">
        {name.charAt(0)}
      </span>
      <div className="assistant-connection-body">
        <div className="assistant-connection-header">
          <span className="assistant-connection-name">{name}</span>
          <span className="integration-state" role="status">
            {assistantConnectionLabel(connection)}
          </span>
        </div>
        {provider && (
          <span className="assistant-connection-account">
            {provider.vendor} · {provider.account}
            {provider.web_search && (
              <span className="assistant-connection-feature">
                <Icon name="discover" />
                Web search
              </span>
            )}
          </span>
        )}
        {connection.state === "failed" && (
          <p className="form-error" role="alert">
            {assistantConnectionError(connection)}
          </p>
        )}
      </div>
      <div className="assistant-connection-actions">
        {first && ready && connection.models.length > 0 && (
          <label className="assistant-model">
            <span className="sr-only">Model</span>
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
        {!first && ready && (
          <button type="button" onClick={() => choose(connection.model ?? null)}>
            Use first
          </button>
        )}
        {!ready && (
          <button type="button" onClick={resume}>
            {connection.state === "failed" ? "Try again" : "Continue"}
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={`Disconnect ${name}`}
          onClick={() => void disconnect()}
        >
          <Icon name="trash" />
        </button>
      </div>
    </li>
  );
}

export function AssistantProviders({
  api,
  run,
  refresh,
  overview,
  connect,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  overview: Overview;
  connect: (resume: Connection | null) => void;
}) {
  const connections = overview.connections;
  const firstReady = connections.find((connection) => connection.state === "ready");
  if (connections.length === 0)
    return (
      <section className="settings-section assistant-start">
        <span className="assistant-start-mark" aria-hidden="true">
          <Icon name="sparkles" />
        </span>
        <h2>Connect an AI provider</h2>
        <button type="button" className="primary button-with-icon" onClick={() => connect(null)}>
          <Icon name="plus" />
          Connect AI
        </button>
      </section>
    );
  return (
    <section className="settings-section assistant-providers">
      <div className="assistant-section-header">
        <h2>Providers</h2>
      </div>
      <ul className="assistant-connections">
        {connections.map((connection) => (
          <ConnectionRow
            key={connection.id}
            api={api}
            run={run}
            refresh={refresh}
            overview={overview}
            connection={connection}
            first={connection.id === firstReady?.id}
            resume={() => connect(connection)}
          />
        ))}
      </ul>
    </section>
  );
}
