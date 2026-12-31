import { useEffect, useId, useRef, useState } from "react";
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
import { ErrorNotice } from "../ErrorNotice";
import { StableLabel } from "../StableLabel";
import { SectionSpinner } from "../Spinner";

type ConnectionStatus = components["schemas"]["ConnectionStatus"];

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
      setStatus(await update_mimorii_reporting(api, policy));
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
        !loadError && <SectionSpinner label="Loading" />
      ) : status.connected ? (
        <>
          <p role="status">{mimoriiStatusLabel(status)}</p>
          <p className="connection-address">{status.baseUrl}</p>
          {status.lastError ? (
            <p role="alert">
              {mimoriiError(status.lastError, "Health reports could not be sent. Check Mimorii.")}
            </p>
          ) : (
            <p className="muted reserved-line">
              {status.lastSentAt && `Last report: ${new Date(status.lastSentAt).toLocaleString()}`}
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
              available={status.availableMetrics}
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
            available={status.availableMetrics}
            disabled={busy}
            onChange={setPolicy}
          />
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
        </form>
      )}
      {error && <ErrorNotice message={error} />}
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
