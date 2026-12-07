import {
  assistantAttemptLabels,
  assistantProviderNames,
  assistantRunOutcome,
  assistantRunSeconds,
  assistantTaskLabels,
  formatAssistantSeconds,
  type AssistantRun,
  type AssistantTask,
} from "@foxytail/features";
import { Icon, type IconName } from "../Icon";

const taskIcons: Record<AssistantTask, IconName> = {
  import_identity: "review",
  release_names: "search",
  release_identity: "review",
  release_pick: "download",
  book_explain: "book",
  book_translate: "languages",
  book_recap: "book",
  book_chapter: "contents",
  book_question: "book",
  recommendations: "sparkles",
  request_recovery: "refresh",
  connection_test: "link",
};

function clock(value: string) {
  return new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function moment(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
}

function RunDetails({ run }: { run: AssistantRun }) {
  return (
    <>
      {run.summary && <p className="assistant-run-summary">{run.summary}</p>}
      {run.attempts.length > 0 && (
        <ol className="assistant-attempts" aria-label="Attempts">
          {run.attempts.map((attempt, index) => (
            <li key={index} data-status={attempt.status}>
              <span className="assistant-attempt-provider">
                {assistantProviderNames[attempt.provider]}
              </span>
              {attempt.model && <span className="assistant-attempt-model">{attempt.model}</span>}
              <span className="assistant-attempt-status">
                {assistantAttemptLabels[attempt.status]}
              </span>
              <span className="assistant-attempt-time">
                {formatAssistantSeconds(attempt.duration_ms / 1000)}
              </span>
            </li>
          ))}
        </ol>
      )}
      {run.sources.length > 0 && (
        <ul className="assistant-sources" aria-label="Sources">
          {run.sources.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                <Icon name="external" />
                {source.title}
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function detailed(run: AssistantRun) {
  return Boolean(run.summary) || run.attempts.length > 0 || run.sources.length > 0;
}

export function AssistantRunEntry({ runs }: { runs: AssistantRun[] }) {
  const [latest] = runs;
  const outcome = assistantRunOutcome(latest);
  const repeated = runs.length > 1;
  const seconds = assistantRunSeconds(latest);
  const heading = (
    <>
      <span className="assistant-run-icon">
        <Icon name={taskIcons[latest.task]} />
      </span>
      <span className="assistant-run-text">
        <span className="assistant-run-title">{latest.title}</span>
        <span className="assistant-run-meta">
          {assistantTaskLabels[latest.task]}
          {seconds !== null && ` · ${formatAssistantSeconds(seconds)}`}
        </span>
        {latest.summary && <span className="assistant-run-preview">{latest.summary}</span>}
      </span>
      <span className="assistant-run-end">
        <span className="assistant-run-outcome">{outcome.label}</span>
        <span className="assistant-run-when">
          {repeated && (
            <span className="assistant-run-count" aria-label={`${runs.length} times`}>
              {runs.length}×
            </span>
          )}
          <time dateTime={latest.created_at} title={moment(latest.created_at)}>
            {clock(latest.created_at)}
          </time>
        </span>
      </span>
    </>
  );
  if (!repeated && !detailed(latest))
    return (
      <li className="assistant-run" data-status={outcome.status}>
        <div className="assistant-run-row">{heading}</div>
      </li>
    );
  return (
    <li className="assistant-run" data-status={outcome.status}>
      <details>
        <summary className="assistant-run-row">{heading}</summary>
        <div className="assistant-run-details">
          {repeated ? (
            <ol className="assistant-repeats">
              {runs.map((run) => (
                <li key={run.id}>
                  <p className="assistant-repeat-heading">
                    <time dateTime={run.created_at} title={moment(run.created_at)}>
                      {clock(run.created_at)}
                    </time>
                  </p>
                  <RunDetails run={run} />
                </li>
              ))}
            </ol>
          ) : (
            <RunDetails run={latest} />
          )}
        </div>
      </details>
    </li>
  );
}
