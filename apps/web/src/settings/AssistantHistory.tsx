import { useCallback, useEffect, useState } from "react";
import { ai_history, type Api } from "@foxytail/sdk";
import {
  assistantDayLabel,
  assistantDays,
  assistantTaskLabels,
  message,
  type AssistantRun,
  type AssistantTask,
} from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import { AssistantRunEntry } from "./AssistantRunEntry";

const tasks = Object.keys(assistantTaskLabels) as AssistantTask[];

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
  const [task, setTask] = useState<AssistantTask | "">("");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(
    async (before: string | null, refreshing = false) => {
      const page = await ai_history(api, {
        failed,
        ...(task ? { task } : {}),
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
    [api, failed, task, request],
  );
  useEffect(() => {
    setRuns(null);
    load(null).catch((failure: unknown) => setError(message(failure)));
    const timer = window.setInterval(() => void load(null, true).catch(() => undefined), 20_000);
    return () => window.clearInterval(timer);
  }, [load]);
  const older = async () => {
    if (!next) return;
    setLoadingOlder(true);
    try {
      await load(next);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setLoadingOlder(false);
    }
  };
  const filtered = failed || task !== "";
  return (
    <section className="settings-section assistant-history" aria-busy={!runs}>
      <div className="assistant-section-header">
        <h2>{title}</h2>
        {!request && (
          <div className="assistant-history-filters">
            <select
              aria-label="Task"
              value={task}
              onChange={(event) => setTask(event.target.value as AssistantTask | "")}
            >
              <option value="">All tasks</option>
              {tasks.map((option) => (
                <option key={option} value={option}>
                  {assistantTaskLabels[option]}
                </option>
              ))}
            </select>
            <div className="segmented" role="group" aria-label="Show">
              <button type="button" aria-pressed={!failed} onClick={() => setFailed(false)}>
                All
              </button>
              <button type="button" aria-pressed={failed} onClick={() => setFailed(true)}>
                Failed
              </button>
            </div>
          </div>
        )}
      </div>
      {error && runs && <ErrorNotice message={error} dismiss={() => setError("")} />}
      {error && !runs && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!runs && !error && (
        <div className="assistant-loading">
          <Spinner label="Loading" />
        </div>
      )}
      {runs && runs.length === 0 && (
        <div className="assistant-empty">
          <p>{filtered ? "Nothing matches." : "Nothing yet."}</p>
          {filtered && (
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                setTask("");
              }}
            >
              Show all
            </button>
          )}
        </div>
      )}
      {runs &&
        assistantDays(runs).map(({ day, groups }) => {
          const label = assistantDayLabel(day);
          return (
            <section key={day} className="assistant-day" aria-label={label}>
              <h3>{label}</h3>
              <ul className="assistant-runs">
                {groups.map((group) => (
                  <AssistantRunEntry key={group.key} runs={group.runs} />
                ))}
              </ul>
            </section>
          );
        })}
      {next && (
        <button
          type="button"
          className="assistant-older button-with-icon"
          disabled={loadingOlder}
          onClick={() => void older()}
        >
          {loadingOlder ? <Spinner /> : <Icon name="chevronDown" />}
          Show older
        </button>
      )}
    </section>
  );
}
