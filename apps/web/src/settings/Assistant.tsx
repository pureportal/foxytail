import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import {
  ai_activate,
  ai_autopilot,
  ai_connect,
  ai_disconnect,
  ai_overview,
  ai_sign_in_code,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { ActionForm } from "../ActionForm";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import "./assistant.css";

type Overview = components["schemas"]["AssistantOverview"];
type ProviderOption = components["schemas"]["ProviderOption"];
type Connection = components["schemas"]["AssistantConnection"];
type Activity = components["schemas"]["AssistantActivity"];
type Run = (work: () => Promise<void>) => Promise<void>;

const connectionErrors: Record<string, string> = {
  ai_signed_out: "Signed out. Sign in again.",
  ai_sign_in_failed: "Sign-in did not finish. Try again.",
  ai_sign_in_expired: "Sign-in timed out. Try again.",
  ai_install_failed: "The download failed. Check the server's internet connection and try again.",
};

const outcomes: Record<Activity["outcome"], string> = {
  imported: "Imported",
  rejected: "Wrong file, searching again",
  review: "Needs your review",
};

function stateLabel(connection: Connection | undefined) {
  if (!connection) return null;
  if (connection.state === "failed") return "Not connected";
  if (connection.state === "signing_in") return connection.sign_in ? "Signing in…" : "Preparing…";
  if (connection.paused_until)
    return `Paused until ${new Date(connection.paused_until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  return "Connected";
}

function status(connection: Connection | undefined) {
  if (!connection) return "off";
  if (connection.state === "failed") return "failed";
  return connection.state === "ready" && !connection.paused_until ? "connected" : "checking";
}

function SignInStep({
  api,
  connection,
  onOpen,
  refresh,
}: {
  api: Api;
  connection: Connection;
  onOpen: (event: MouseEvent<HTMLAnchorElement>, url: string) => void;
  refresh: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const step = connection.sign_in;
  if (!step) return null;
  const code = step.code;
  const copyable = Boolean(code && window.isSecureContext && navigator.clipboard);
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (code && copyable)
      void navigator.clipboard.writeText(code).then(
        () => setCopied(true),
        () => setCopied(false),
      );
    onOpen(event, step.url);
  };
  return (
    <div className="assistant-sign-in">
      {step.code && (
        <p className="assistant-code">
          <span aria-label="Sign-in code">{step.code}</span>
          {copied && <span className="integration-state">Copied</span>}
        </p>
      )}
      <a
        className="assistant-sign-in-link"
        href={step.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={open}
      >
        {copyable ? "Copy code and sign in" : "Open sign-in page"}
      </a>
      {!step.code && (
        <ActionForm
          label="Continue"
          success="Sent."
          reset
          action={async (data) => {
            await ai_sign_in_code(
              api,
              { id: connection.id },
              { code: String(data.get("code") ?? "") },
            );
            await refresh();
          }}
        >
          <label className="full-width">
            Code
            <input
              name="code"
              required
              autoComplete="off"
              spellCheck={false}
              maxLength={2048}
              onPaste={(event) => {
                const form = event.currentTarget.form;
                window.requestAnimationFrame(() => form?.requestSubmit());
              }}
            />
          </label>
        </ActionForm>
      )}
      {step.code_rejected && (
        <p className="form-error" role="alert">
          Code not accepted. Copy the newest code from the sign-in page.
        </p>
      )}
    </div>
  );
}

function MethodRow({
  api,
  run,
  refresh,
  provider,
  connection,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  provider: ProviderOption;
  connection: Connection | undefined;
}) {
  const confirm = useConfirm();
  const [asking, setAsking] = useState(false);
  const signInWindow = useRef<Window | null>(null);
  const label = stateLabel(connection);
  useEffect(() => {
    if (connection?.state === "signing_in") return;
    signInWindow.current?.close();
    signInWindow.current = null;
  }, [connection?.state]);
  const openSignIn = (event: MouseEvent<HTMLAnchorElement>, url: string) => {
    const opened = window.open(
      "about:blank",
      `foxytail-${provider.provider}`,
      "popup,width=560,height=760",
    );
    if (!opened) return;
    event.preventDefault();
    opened.opener = null;
    opened.location.href = url;
    signInWindow.current = opened;
  };
  const connect = () => {
    if (provider.access === "api_key") {
      setAsking(true);
      return;
    }
    void run(async () => {
      await ai_connect(api, { provider: provider.provider });
      await refresh();
    });
  };
  const disconnect = async () => {
    if (!connection) return;
    const question =
      connection.state === "signing_in"
        ? `Sign-in to ${provider.vendor} will stop.`
        : `${provider.vendor} (${provider.account}) will be disconnected.`;
    if (!(await confirm(question, "Disconnect"))) return;
    await run(async () => {
      await ai_disconnect(api, { id: connection.id });
      await refresh();
    });
  };
  return (
    <li className="assistant-method" data-status={status(connection)}>
      <div className="assistant-method-header">
        <span className="assistant-method-name">{provider.account}</span>
        {label && (
          <span className="integration-state" role="status">
            {label}
          </span>
        )}
        {!connection || connection.state === "failed" ? (
          <button className={connection ? "" : "primary"} onClick={connect}>
            {connection
              ? "Try again"
              : provider.access === "api_key"
                ? "Add API key"
                : "Sign in with browser"}
          </button>
        ) : (
          <button
            className="icon-button integration-remove"
            aria-label={`Disconnect ${provider.vendor} ${provider.account}`}
            onClick={() => void disconnect()}
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
      {connection?.state === "failed" && (
        <p className="form-error" role="alert">
          {connectionErrors[connection.error ?? ""] ?? "Connection failed. Try again."}
        </p>
      )}
      {connection?.state === "signing_in" && (
        <SignInStep api={api} connection={connection} onOpen={openSignIn} refresh={refresh} />
      )}
      {asking && (
        <Modal title={`${provider.vendor} API key`} onClose={() => setAsking(false)}>
          <ActionForm
            label="Connect"
            success="Connected."
            onSaved={() => setAsking(false)}
            action={async (data) => {
              await ai_connect(api, {
                provider: provider.provider,
                api_key: String(data.get("api_key") ?? ""),
              });
              await refresh();
            }}
          >
            <label className="full-width">
              API key
              <input
                name="api_key"
                type="password"
                required
                maxLength={512}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            {provider.key_page && (
              <a href={provider.key_page} target="_blank" rel="noopener noreferrer">
                Get an API key
              </a>
            )}
          </ActionForm>
        </Modal>
      )}
    </li>
  );
}

function ActiveChoice({
  api,
  run,
  refresh,
  overview,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  overview: Overview;
}) {
  const ready = overview.connections.filter((connection) => connection.state === "ready");
  const active = ready.find((connection) => connection.id === overview.active) ?? ready[0];
  if (!active) return null;
  const name = (connection: Connection) => {
    const provider = overview.providers.find((entry) => entry.provider === connection.provider);
    return provider ? `${provider.vendor} · ${provider.account}` : connection.provider;
  };
  const choose = (connection: Connection, model: string | null) =>
    void run(async () => {
      await ai_activate(api, { connection: connection.id, model });
      await refresh();
    });
  const toggleAutopilot = (enabled: boolean) =>
    void run(async () => {
      await ai_autopilot(api, { enabled });
      await refresh();
    });
  return (
    <div className="integration-card assistant-active">
      <label>
        Provider
        <select
          value={active.id}
          onChange={(event) => {
            const chosen = ready.find((connection) => connection.id === event.target.value);
            if (chosen) choose(chosen, chosen.model ?? null);
          }}
        >
          {ready.map((connection) => (
            <option key={connection.id} value={connection.id}>
              {name(connection)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Model
        <select
          value={active.model ?? ""}
          disabled={!active.models.length}
          onChange={(event) => choose(active, event.target.value || null)}
        >
          <option value="">
            {active.recommended_model ? `Recommended (${active.recommended_model})` : "Recommended"}
          </option>
          {active.models.map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
        </select>
      </label>
      <label className="switch-field">
        <input
          type="checkbox"
          role="switch"
          checked={overview.autopilot}
          onChange={(event) => toggleAutopilot(event.target.checked)}
        />
        Autopilot
      </label>
    </div>
  );
}

export function AssistantSettings({ api, run }: { api: Api; run: Run }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [stale, setStale] = useState(false);
  const refresh = useCallback(async () => {
    setOverview(await ai_overview(api));
    setStale(false);
  }, [api]);
  const signingIn = overview?.connections.some((connection) => connection.state === "signing_in");
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    const timer = window.setInterval(
      () => void refresh().catch(() => setStale(true)),
      signingIn ? 2_000 : 15_000,
    );
    return () => window.clearInterval(timer);
  }, [refresh, signingIn]);
  const vendors = overview
    ? [
        ...new Set(
          overview.providers.filter((entry) => entry.available).map((entry) => entry.vendor),
        ),
      ]
    : [];
  return (
    <section className="settings-list" aria-busy={!overview}>
      <h2 className="settings-page-title">AI</h2>
      {stale && (
        <p className="form-error" role="alert">
          Status could not be refreshed.
        </p>
      )}
      {overview && (
        <>
          <ActiveChoice api={api} run={run} refresh={refresh} overview={overview} />
          <ul className="integration-list">
            {vendors.map((vendor) => {
              const methods = overview.providers.filter(
                (entry) => entry.available && entry.vendor === vendor,
              );
              return (
                <li key={vendor} className="integration-card">
                  <div className="integration-card-title">
                    <h3>{vendor}</h3>
                  </div>
                  <ul className="assistant-methods">
                    {methods.map((provider) => (
                      <MethodRow
                        key={provider.provider}
                        api={api}
                        run={run}
                        refresh={refresh}
                        provider={provider}
                        connection={overview.connections.find(
                          (connection) => connection.provider === provider.provider,
                        )}
                      />
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
          {overview.activity.length > 0 && (
            <section className="settings-section assistant-activity">
              <h2>Activity</h2>
              <ul>
                {overview.activity.map((entry) => (
                  <li key={entry.id} data-outcome={entry.outcome}>
                    <strong>{entry.title}</strong>
                    <span>{outcomes[entry.outcome]}</span>
                    <p>{entry.reason}</p>
                    <time dateTime={entry.created_at}>
                      {new Date(entry.created_at).toLocaleString()}
                    </time>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  );
}
