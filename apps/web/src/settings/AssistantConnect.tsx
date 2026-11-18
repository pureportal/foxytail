import { useEffect, useRef, useState, type RefObject } from "react";
import { ai_connect, ai_sign_in_code, type Api } from "@foxytail/sdk";
import {
  assistantConnectionError,
  assistantProviderNames,
  assistantSignInLabel,
  message,
  type AssistantConnection as Connection,
  type AssistantOverview as Overview,
  type AssistantProvider as ProviderOption,
} from "@foxytail/features";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { Spinner } from "../Spinner";

function openPopup() {
  return window.open("about:blank", "foxytail-sign-in", "popup,width=560,height=760");
}

function SignInProgress({
  api,
  connection,
  popup,
  refresh,
}: {
  api: Api;
  connection: Connection;
  popup: RefObject<Window | null>;
  refresh: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const step = connection.sign_in;
  if (step?.phase === "installing")
    return (
      <div className="assistant-step">
        <p>{assistantSignInLabel(connection)}</p>
        <progress max={1} value={step.progress ?? 0} />
      </div>
    );
  if (step?.phase !== "waiting" || !step.url)
    return (
      <div className="assistant-step">
        <Spinner label={assistantSignInLabel(connection)} />
        <p>{assistantSignInLabel(connection)}</p>
      </div>
    );
  const url = step.url;
  const code = step.code;
  const open = () => {
    if (code && window.isSecureContext && navigator.clipboard)
      void navigator.clipboard.writeText(code).then(
        () => setCopied(true),
        () => setCopied(false),
      );
    const opened = popup.current && !popup.current.closed ? popup.current : openPopup();
    if (!opened) {
      window.open(url, "_blank", "noopener");
      return;
    }
    opened.location.href = url;
    popup.current = opened;
  };
  const redirect = connection.provider === "openrouter";
  return (
    <div className="assistant-step">
      {code && (
        <p className="assistant-code">
          <span aria-label="Sign-in code">{code}</span>
          {copied && <Icon name="check" />}
        </p>
      )}
      <button type="button" className="primary" onClick={open}>
        {code ? "Copy code and sign in" : redirect ? "Continue to OpenRouter" : "Open sign-in page"}
      </button>
      {!code && !redirect && (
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
            Code from the sign-in page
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
      <p className="assistant-waiting">
        <Spinner />
        Waiting for sign-in
      </p>
    </div>
  );
}

function KeyForm({
  api,
  provider,
  connected,
}: {
  api: Api;
  provider: ProviderOption;
  connected: () => Promise<void>;
}) {
  return (
    <ActionForm
      label="Connect"
      success="Connected."
      action={async (data) => {
        await ai_connect(api, {
          provider: provider.provider,
          api_key: String(data.get("api_key") ?? ""),
        });
        await connected();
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
  );
}

export function AssistantConnect({
  api,
  overview,
  resume,
  refresh,
  onClose,
}: {
  api: Api;
  overview: Overview;
  resume: Connection | null;
  refresh: () => Promise<void>;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<ProviderOption | null>(
    () => overview.providers.find((provider) => provider.provider === resume?.provider) ?? null,
  );
  const [connectionId, setConnectionId] = useState<string | null>(resume?.id ?? null);
  const [error, setError] = useState("");
  const popup = useRef<Window | null>(null);
  const connection = overview.connections.find((entry) => entry.id === connectionId);
  useEffect(() => {
    if (connection?.state === "signing_in") return;
    popup.current?.close();
    popup.current = null;
  }, [connection?.state]);
  useEffect(() => () => popup.current?.close(), []);
  const ready = new Set(
    overview.connections.filter((entry) => entry.state === "ready").map((entry) => entry.provider),
  );
  const options = overview.providers
    .filter((provider) => provider.available && !ready.has(provider.provider))
    .sort((left, right) => Number(left.access === "api_key") - Number(right.access === "api_key"));
  const start = (provider: ProviderOption) => {
    setChosen(provider);
    setError("");
    if (provider.access === "api_key") return;
    if (provider.access === "redirect") popup.current = openPopup();
    void ai_connect(api, { provider: provider.provider }).then(
      async (started) => {
        setConnectionId(started.id);
        const url = started.sign_in?.url;
        if (provider.access === "redirect" && url) {
          if (popup.current && !popup.current.closed) popup.current.location.href = url;
          else window.open(url, "_blank", "noopener");
        }
        await refresh();
      },
      (failure: unknown) => {
        popup.current?.close();
        setError(message(failure));
      },
    );
  };
  const title = chosen ? assistantProviderNames[chosen.provider] : "Connect AI";
  return (
    <Modal title={title} onClose={onClose} className="assistant-connect">
      {!chosen && (
        <ul className="assistant-options">
          {options.map((provider) => (
            <li key={provider.provider}>
              <button type="button" onClick={() => start(provider)}>
                <span className="assistant-option-name">
                  {assistantProviderNames[provider.provider]}
                </span>
                <span className="assistant-option-method">
                  {provider.account} · {provider.access === "api_key" ? "API key" : "Sign in"}
                  {provider.web_search && " · Web search"}
                </span>
                <Icon name="chevronRight" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen?.access === "api_key" && (
        <KeyForm
          api={api}
          provider={chosen}
          connected={async () => {
            await refresh();
            onClose();
          }}
        />
      )}
      {chosen && chosen.access !== "api_key" && !connection && !error && (
        <div className="assistant-step">
          <Spinner label="Preparing…" />
          <p>Preparing…</p>
        </div>
      )}
      {connection?.state === "signing_in" && (
        <SignInProgress api={api} connection={connection} popup={popup} refresh={refresh} />
      )}
      {connection?.state === "ready" && (
        <div className="assistant-step" data-status="connected">
          <p className="assistant-result">
            <Icon name="check" />
            Connected
          </p>
          <button type="button" className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      )}
      {(connection?.state === "failed" || error) && chosen && (
        <div className="assistant-step">
          <p className="form-error" role="alert">
            {error || (connection && assistantConnectionError(connection))}
          </p>
          <button type="button" className="primary" onClick={() => start(chosen)}>
            Try again
          </button>
        </div>
      )}
    </Modal>
  );
}
