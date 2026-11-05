import { useEffect, useId, useRef, useState } from "react";
import {
  MimoriiMetricFields,
  type ReportingPolicy,
  type MetricDefinition,
} from "./MimoriiMetricFields";
import type { Api } from "@foxytail/sdk";
import { useConfirm } from "../Confirmation";

type ConnectionStatus = {
  enabled: boolean;
  report_problems: boolean;
  metrics: string[];
  available_metrics: MetricDefinition[];
  connected: boolean;
  base_url: string;
  last_attempt_at: string | null;
  last_sent_at: string | null;
  last_error: string | null;
};

const errors: Record<string, string> = {
  mimorii_invalid_url: "Enter an HTTPS Mimorii server URL.",
  mimorii_invalid_code: "Paste the enrollment code from Mimorii.",
  mimorii_code_rejected: "The code was rejected. Create a new enrollment code in Mimorii.",
  mimorii_unreachable: "Mimorii could not be reached. Check the server URL and try again.",
  mimorii_report_rejected: "Mimorii rejected the report. Check the monitor and try again.",
};

export function MimoriiSettings({ api }: { api: Api }) {
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [baseUrl, setBaseUrl] = useState("https://mimorii.app");
  const [code, setCode] = useState("");
  const [policy, setPolicy] = useState<ReportingPolicy>({
    enabled: false,
    report_problems: false,
    metrics: [],
  });
  const initialized = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const confirm = useConfirm();
  const id = useId();
  useEffect(() => {
    if (busy) return;
    let active = true;
    const refresh = async () => {
      try {
        const result = await api.request<ConnectionStatus>("/api/v1/server/mimorii");
        if (active) {
          setStatus(result);
          if (!initialized.current) {
            setPolicy({
              enabled: result.enabled,
              report_problems: result.report_problems,
              metrics: result.metrics,
            });
            initialized.current = true;
          }
          setLoadError(false);
        }
      } catch {
        if (active) setLoadError(true);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [api, busy, retry]);

  let enrollmentUrl: string | null = null;
  try {
    const url = new URL(baseUrl.trim());
    if (
      url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    ) {
      url.pathname = `${url.pathname.replace(/\/$/, "").replace(/\/api$/, "")}/app/monitoring/heartbeats`;
      url.search = "connect=foxytail";
      url.hash = "";
      if (!url.username && !url.password) enrollmentUrl = url.toString();
    }
  } catch {
    enrollmentUrl = null;
  }

  async function connect() {
    setBusy(true);
    setError("");
    try {
      setStatus(
        await api.request<ConnectionStatus>("/api/v1/server/mimorii", "PUT", {
          base_url: baseUrl.trim(),
          enrollment_code: code.trim(),
          policy,
        }),
      );
      setCode("");
    } catch (failure) {
      setError(
        errors[failure instanceof Error ? failure.message : ""] ?? "Connection failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!(await confirm("Disconnect and pause this monitor in Mimorii?", "Disconnect Mimorii")))
      return;
    setBusy(true);
    setError("");
    try {
      await api.request("/api/v1/server/mimorii", "DELETE");
      setBaseUrl(status!.base_url);
      setStatus({
        ...status!,
        connected: false,
        base_url: status!.base_url,
        last_attempt_at: null,
        last_sent_at: null,
        last_error: null,
      });
    } catch {
      setError("Mimorii could not be disconnected. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function savePolicy() {
    setBusy(true);
    setError("");
    try {
      setStatus(await api.request<ConnectionStatus>("/api/v1/server/mimorii", "PATCH", policy));
    } catch (failure) {
      setError(
        errors[failure instanceof Error ? failure.message : ""] ??
          "Settings could not be saved. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-section">
      <h2>Mimorii</h2>
      {!status ? (
        !loadError && <p role="status">Loading…</p>
      ) : status.connected ? (
        <>
          <p role="status">
            {!status.enabled
              ? "Reporting paused"
              : status.last_error
                ? "Reports failing"
                : "Connected"}
          </p>
          <p className="connection-address">{status.base_url}</p>
          {status.last_sent_at && (
            <p className="muted">Last report: {new Date(status.last_sent_at).toLocaleString()}</p>
          )}
          {status.last_error && (
            <p role="alert">
              {errors[status.last_error] ?? "Health reports could not be sent. Check Mimorii."}
            </p>
          )}
          <button disabled={busy} onClick={() => void disconnect()}>
            Disconnect Mimorii
          </button>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void savePolicy();
            }}
          >
            <MimoriiMetricFields
              policy={policy}
              available={status.available_metrics}
              disabled={busy}
              onChange={setPolicy}
            />
            <button type="submit" disabled={busy}>
              Save reporting settings
            </button>
          </form>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void connect();
          }}
        >
          <details>
            <summary>Server URL</summary>
            <label htmlFor={`${id}-server`}>Mimorii URL</label>
            <input
              id={`${id}-server`}
              type="url"
              required
              value={baseUrl}
              disabled={busy}
              onChange={(event) => setBaseUrl(event.target.value)}
            />
          </details>
          <div className="row">
            {enrollmentUrl && (
              <a href={enrollmentUrl} target="_blank" rel="noopener noreferrer">
                Get enrollment code
              </a>
            )}
          </div>
          <label htmlFor={`${id}-code`}>Enrollment code</label>
          <input
            id={`${id}-code`}
            type="password"
            autoComplete="off"
            required
            value={code}
            disabled={busy}
            onChange={(event) => setCode(event.target.value)}
          />
          <MimoriiMetricFields
            policy={policy}
            available={status.available_metrics}
            disabled={busy}
            onChange={setPolicy}
          />
          <button
            className="primary"
            type="submit"
            disabled={busy || !code.trim() || !enrollmentUrl}
          >
            {busy ? "Connecting…" : "Connect Mimorii"}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {loadError && (
        <div>
          <p role="alert">Connection status could not be loaded.</p>
          <button disabled={busy} onClick={() => setRetry((value) => value + 1)}>
            Retry
          </button>
        </div>
      )}
    </section>
  );
}
