import { useCallback, useEffect, useState } from "react";
import { ai_history, type Api } from "@foxytail/sdk";
import {
  assistantAttemptLabels,
  assistantProviderNames,
  assistantRunOutcome,
  assistantTaskLabels,
  message,
  type AssistantRun,
} from "@foxytail/features";
import { Spinner } from "../Spinner";

function seconds(milliseconds: number) {
  return `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 1 : 0)} s`;
}

function RunEntry({ run }: { run: AssistantRun }) {
  const outcome = assistantRunOutcome(run);
  const time = new Date(run.created_at);
  return (
    <li className="assistant-run" data-status={outcome.status}>
      <details>
        <summary>
          <span className="assistant-run-task">{assistantTaskLabels[run.task]}</span>
          <span className="assistant-run-title">{run.title}</span>
          <span className="assistant-run-outcome">{outcome.label}</span>
          <time dateTime={run.created_at}>
            {time.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}
          </time>
        </summary>
        <div className="assistant-run-details">
          {run.summary && <p>{run.summary}</p>}
          {run.attempts.length > 0 && (
            <ol className="assistant-run-attempts">
              {run.attempts.map((attempt, index) => (
                <li key={index} data-status={attempt.status}>
                  <span>{assistantProviderNames[attempt.provider]}</span>
                  {attempt.model && <span>{attempt.model}</span>}
                  <span>{assistantAttemptLabels[attempt.status]}</span>
                  <span>{seconds(attempt.duration_ms)}</span>
                </li>
              ))}
            </ol>
          )}
          {run.sources.length > 0 && (
            <ul className="assistant-sources">
              {run.sources.map((source) => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    {source.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </li>
  );
}

export function AssistantHistory({
  api,
  request,
  title = "History",
}: {
  api: Api;
  request?: string;
  title?: string;
}) {
  const [runs, setRuns] = useState<AssistantRun[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(
    async (before: string | null, refreshing = false) => {
      const page = await ai_history(api, {
        failed,
        ...(before ? { before } : {}),
        ...(request ? { request } : {}),
      });
      setError("");
      setRuns((current) => {
        if (before && current) return [...current, ...page.runs];
        const oldest = page.runs.at(-1)?.created_at;
        if (!refreshing || !current || !oldest) return page.runs;
        return [...page.runs, ...current.filter((run) => run.created_at < oldest)];
      });
      if (!refreshing) setNext(page.next ?? null);
    },
    [api, failed, request],
  );
  useEffect(() => {
    setRuns(null);
    load(null).catch((failure: unknown) => setError(message(failure)));
    const timer = window.setInterval(() => void load(null, true).catch(() => undefined), 20_000);
    return () => window.clearInterval(timer);
  }, [load]);
  return (
    <section className="settings-section assistant-history" aria-busy={!runs}>
      <div className="assistant-history-header">
        <h2>{title}</h2>
        {!request && (
          <div className="segmented" role="group" aria-label="Show">
            <button type="button" aria-pressed={!failed} onClick={() => setFailed(false)}>
              All
            </button>
            <button type="button" aria-pressed={failed} onClick={() => setFailed(true)}>
              Failed
            </button>
          </div>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!runs && !error && <Spinner label="Loading" />}
      {runs && runs.length === 0 && <p className="assistant-empty">Nothing yet.</p>}
      {runs && runs.length > 0 && (
        <ul className="assistant-runs">
          {runs.map((run) => (
            <RunEntry key={run.id} run={run} />
          ))}
        </ul>
      )}
      {next && (
        <button
          type="button"
          onClick={() => void load(next).catch((failure: unknown) => setError(message(failure)))}
        >
          Show older
        </button>
      )}
    </section>
  );
}
