import { useEffect, useState } from "react";
import { allPages, list_release_searches, type Api } from "@foxytail/sdk";
import type { MediaRequest } from "@foxytail/contracts";
import {
  formatBytes,
  message,
  releaseReasons,
  requestAge,
  requestProgress,
  type RequestSearch,
} from "@foxytail/features";
import { ErrorNotice } from "./ErrorNotice";
import { SectionSpinner } from "./Spinner";
import { AssistantHistory } from "./settings/AssistantHistory";
import "./settings/assistant.css";

function reason(code: string) {
  return releaseReasons[code] ?? code.replaceAll("_", " ");
}

function outcome(search: RequestSearch) {
  if (search.chosen) return { label: "Downloaded", tone: "done" };
  if (search.found === 0) return { label: "Nothing found", tone: "idle" };
  if (search.usable > 0) return { label: `${search.usable} usable`, tone: "usable" };
  return { label: "Nothing usable", tone: "rejected" };
}

function rejection(release: RequestSearch["releases"][number]) {
  return reason(
    release.reasons.find((code) => !code.endsWith("_matched")) ??
      release.reasons[0] ??
      "below_minimum_score",
  );
}

function SearchEntry({ search, open }: { search: RequestSearch; open: boolean }) {
  const [rejected, setRejected] = useState(false);
  const result = outcome(search);
  const most = Math.max(1, ...search.reasons.map((entry) => entry.count));
  const releases = search.releases.filter((release) => rejected || release.usable);
  const hidden =
    search.releases.length - search.releases.filter((release) => release.usable).length;
  return (
    <li className="search-entry" data-tone={result.tone}>
      <details open={open}>
        <summary>
          <time dateTime={search.createdAt} title={new Date(search.createdAt).toLocaleString()}>
            {requestAge(search.createdAt)}
          </time>
          <span className="search-entry-indexer">{search.indexer}</span>
          <span className="search-entry-found">
            {search.found} {search.found === 1 ? "result" : "results"}
          </span>
          <span className="search-entry-outcome">{result.label}</span>
        </summary>
        <div className="search-entry-details">
          {search.chosen && <p className="search-entry-chosen">{search.chosen}</p>}
          {search.queries.length > 0 && (
            <ul className="search-entry-queries" aria-label="Searched for">
              {search.queries.map((query) => (
                <li key={query}>{query}</li>
              ))}
            </ul>
          )}
          {search.reasons.length > 0 && (
            <section aria-label="Why releases were skipped">
              <h4>Skipped</h4>
              <ul className="search-entry-reasons">
                {search.reasons.map((entry) => (
                  <li key={entry.reason}>
                    <span>{reason(entry.reason)}</span>
                    <meter min={0} max={most} value={entry.count} />
                    <span className="search-entry-count">{entry.count}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {search.releases.length > 0 && (
            <section aria-label="Releases">
              <div className="search-entry-heading">
                <h4>Releases</h4>
                {hidden > 0 && (
                  <button
                    type="button"
                    className="title-filter-toggle"
                    aria-pressed={rejected}
                    onClick={() => setRejected((value) => !value)}
                  >
                    Show skipped
                    <span className="request-group-count">{hidden}</span>
                  </button>
                )}
              </div>
              {releases.length > 0 ? (
                <ul className="search-entry-releases">
                  {releases.map((release, index) => (
                    <li key={`${release.title}:${index}`} data-usable={release.usable || undefined}>
                      <span className="search-entry-release-title">{release.title}</span>
                      <span className="search-entry-release-facts">
                        {release.size ? <span>{formatBytes(release.size)}</span> : null}
                        <span>
                          {release.usable ? `Score ${release.score}` : rejection(release)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="search-entry-empty">No usable releases.</p>
              )}
            </section>
          )}
        </div>
      </details>
    </li>
  );
}

export function RequestSearches({ api, request }: { api: Api; request: MediaRequest }) {
  const [searches, setSearches] = useState<RequestSearch[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const load = () =>
      allPages((query) => list_release_searches(api, { id: request.id }, query)).then(
        (found) => {
          if (!active) return;
          setSearches(found);
          setError("");
        },
        (failure: unknown) => active && setError(message(failure)),
      );
    void load();
    const timer = window.setInterval(() => void load(), 20_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [api, request.id]);
  const progress = requestProgress(request);
  return (
    <div className="request-searches">
      <div className="request-searches-summary" data-tone={progress.tone}>
        <span className="request-searches-state">{progress.label}</span>
        {progress.detail && <span>{progress.detail}</span>}
      </div>
      {error && searches && <ErrorNotice message={error} />}
      {error && !searches && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!searches && !error && <SectionSpinner label="Loading" />}
      {searches && searches.length === 0 && <p className="assistant-empty">No searches yet.</p>}
      {searches && searches.length > 0 && (
        <ol className="search-entries">
          {searches.map((search, index) => (
            <SearchEntry key={search.id} search={search} open={index === 0} />
          ))}
        </ol>
      )}
      <AssistantHistory api={api} request={request.id} title="AI" />
    </div>
  );
}
