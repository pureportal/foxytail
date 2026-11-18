import { useEffect, useId, useRef, useState } from "react";
import {
  MimoriiMetricFields,
  type ReportingPolicy,
  type MetricDefinition,
} from "./MimoriiMetricFields";
import type { Api } from "@foxytail/sdk";
import {
  mimoriiDefaultUrl,
  mimoriiEnrollmentUrl,
  mimoriiError,
  mimoriiFailure,
  mimoriiPolicy,
  mimoriiStatusLabel,
} from "@foxytail/features";
import { useConfirm } from "../Confirmation";
import { ErrorNotice } from "../ErrorNotice";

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

export function MimoriiSettings({ api }: { api: Api }) {
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [baseUrl, setBaseUrl] = useState(mimoriiDefaultUrl);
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
            setPolicy(mimoriiPolicy(result));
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

  const enrollmentUrl = mimoriiEnrollmentUrl(baseUrl);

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
      setError(mimoriiFailure(failure, "Connection failed. Try again."));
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
      setError(mimoriiFailure(failure, "Settings could not be saved. Try again."));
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
          <p role="status">{mimoriiStatusLabel(status)}</p>
          <p className="connection-address">{status.base_url}</p>
          {status.last_sent_at && (
            <p className="muted">Last report: {new Date(status.last_sent_at).toLocaleString()}</p>
          )}
          {status.last_error && (
            <p role="alert">
              {mimoriiError(status.last_error, "Health reports could not be sent. Check Mimorii.")}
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
      {loadError && status && <ErrorNotice message="Connection status could not be refreshed." />}
      {loadError && !status && (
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
