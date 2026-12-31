import { useEffect, useRef, useState } from "react";
import { MimoriiMetricFields, type ReportingPolicy } from "./MimoriiMetricFields";
import {
  connect_mimorii,
  disconnect_mimorii,
  get_mimorii_connection,
  update_mimorii_reporting,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import {
  mimoriiDefaultUrl,
  mimoriiEnrollmentUrl,
  mimoriiError,
  mimoriiFailure,
  mimoriiPolicy,
  mimoriiStatusLabel,
} from "@foxytail/features";
import { useConfirm } from "../Confirmation";
import { DraftStatus } from "../DraftStatus";
import { ErrorNotice } from "../ErrorNotice";
import { LoadFailed } from "../LoadFailed";
import { StableLabel } from "../StableLabel";
import { PageSpinner } from "../Spinner";

type ConnectionStatus = components["schemas"]["ConnectionStatus"];

function samePolicy(left: ReportingPolicy, right: ReportingPolicy) {
  return (
    left.enabled === right.enabled &&
    left.reportProblems === right.reportProblems &&
    left.metrics.length === right.metrics.length &&
    left.metrics.every((metric) => right.metrics.includes(metric))
  );
}

function reportState(status: ConnectionStatus) {
  if (!status.enabled) return "paused";
  return status.lastError ? "failing" : "connected";
}

export function MimoriiSettings({ api }: { api: Api }) {
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [baseUrl, setBaseUrl] = useState(mimoriiDefaultUrl);
  const [code, setCode] = useState("");
  const [policy, setPolicy] = useState<ReportingPolicy>({
    enabled: false,
    reportProblems: false,
    metrics: [],
  });
  const initialized = useRef(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const confirm = useConfirm();
  useEffect(() => {
    if (busy) return;
    let active = true;
    const refresh = async () => {
      try {
        const result = await get_mimorii_connection(api);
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
        await connect_mimorii(api, {
          baseUrl: baseUrl.trim(),
          enrollmentCode: code.trim(),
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
      await disconnect_mimorii(api);
      setBaseUrl(status!.baseUrl);
      setStatus({
        ...status!,
        connected: false,
        lastAttemptAt: null,
        lastSentAt: null,
        lastError: null,
      });
    } catch (failure) {
      setError(mimoriiFailure(failure, "Mimorii could not be disconnected. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function savePolicy() {
    setBusy(true);
    setError("");
    try {
      const updated = await update_mimorii_reporting(api, policy);
      setStatus(updated);
      setPolicy(mimoriiPolicy(updated));
      setSaved(true);
    } catch (failure) {
      setError(mimoriiFailure(failure, "Settings could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const changePolicy = (next: ReportingPolicy) => {
    setSaved(false);
    setPolicy(next);
  };

  if (!status)
    return loadError ? (
      <LoadFailed retry={() => setRetry((value) => value + 1)} />
    ) : (
      <PageSpinner label="Loading" />
    );
  const dirty = !samePolicy(policy, mimoriiPolicy(status));
  return (
    <div className="settings-list">
      <section className="settings-section">
        {status.connected ? (
          <>
            <div className="settings-heading">
              <h3>Mimorii</h3>
              <button disabled={busy} onClick={() => void disconnect()}>
                Disconnect Mimorii
              </button>
            </div>
            <div className="monitoring-connection">
              <p role="status" data-state={reportState(status)}>
                {mimoriiStatusLabel(status)}
              </p>
              <p className="muted">{status.baseUrl}</p>
              {status.lastError ? (
                <p role="alert">
                  {mimoriiError(
                    status.lastError,
                    "Health reports could not be sent. Check Mimorii.",
                  )}
                </p>
              ) : (
                <p className="muted reserved-line">
                  {status.lastSentAt &&
                    `Last report ${new Date(status.lastSentAt).toLocaleString()}`}
                </p>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="settings-heading">
              <h3>Connect Mimorii</h3>
              {enrollmentUrl && (
                <a href={enrollmentUrl} target="_blank" rel="noopener noreferrer">
                  Get enrollment code
                </a>
              )}
            </div>
            <form
              className="monitoring-form"
              onSubmit={(event) => {
                event.preventDefault();
                void connect();
              }}
            >
              <label className="settings-field">
                Enrollment code
                <input
                  type="password"
                  autoComplete="off"
                  required
                  value={code}
                  disabled={busy}
                  onChange={(event) => setCode(event.target.value)}
                />
              </label>
              <details>
                <summary>Server URL</summary>
                <label className="settings-field">
                  Mimorii URL
                  <input
                    type="url"
                    required
                    value={baseUrl}
                    disabled={busy}
                    onChange={(event) => setBaseUrl(event.target.value)}
                  />
                </label>
              </details>
              <MimoriiMetricFields
                policy={policy}
                available={status.availableMetrics}
                disabled={busy}
                onChange={changePolicy}
              />
              <div className="form-actions">
                <button
                  className="primary"
                  type="submit"
                  disabled={busy || !code.trim() || !enrollmentUrl}
                >
                  <StableLabel
                    value={busy ? "Connecting…" : "Connect Mimorii"}
                    options={["Connect Mimorii", "Connecting…"]}
                  />
                </button>
              </div>
            </form>
          </>
        )}
      </section>
      {status.connected && (
        <section className="settings-section">
          <h3>Reports</h3>
          <form
            className="monitoring-form"
            data-unsaved={dirty || undefined}
            onSubmit={(event) => {
              event.preventDefault();
              void savePolicy();
            }}
          >
            <MimoriiMetricFields
              policy={policy}
              available={status.availableMetrics}
              disabled={busy}
              onChange={changePolicy}
            />
            <div className="form-actions">
              <button className="primary" type="submit" disabled={busy || !dirty}>
                Save
              </button>
              <DraftStatus
                dirty={dirty}
                saved={saved}
                busy={busy}
                onDiscard={() => changePolicy(mimoriiPolicy(status))}
              />
            </div>
          </form>
        </section>
      )}
      {error && <ErrorNotice message={error} />}
      {loadError && <ErrorNotice message="Connection status could not be refreshed." />}
    </div>
  );
}
