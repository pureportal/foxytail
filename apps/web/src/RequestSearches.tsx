import { useEffect, useState } from "react";
import { request_searches, type Api } from "@foxytail/sdk";
import { formatBytes, message, releaseReasons, type RequestSearch } from "@foxytail/features";
import { ErrorNotice } from "./ErrorNotice";
import { Spinner } from "./Spinner";
import { AssistantHistory } from "./settings/AssistantHistory";
import "./settings/assistant.css";

function reason(code: string) {
  return releaseReasons[code] ?? code.replaceAll("_", " ");
}

function SearchEntry({ search, open }: { search: RequestSearch; open: boolean }) {
  const time = new Date(search.created_at).toLocaleString(undefined, {
    dateStyle: "short",
    timeStyle: "short",
  });
  return (
    <li className="request-search" data-usable={search.usable > 0 || undefined}>
      <details open={open}>
        <summary>
          <span className="request-search-indexer">{search.indexer}</span>
          <span className="request-search-count">
            {search.found === 0
              ? "Nothing found"
              : `${search.found} found, ${search.usable} usable`}
          </span>
          <time dateTime={search.created_at}>{time}</time>
        </summary>
        <div className="request-search-details">
          {search.queries.length > 0 && <p>Searched for {search.queries.join(", ")}</p>}
          {search.chosen && <p className="request-search-chosen">Downloaded {search.chosen}</p>}
          {search.reasons.length > 0 && (
            <ul className="request-search-reasons" aria-label="Rejected because">
              {search.reasons.map((entry) => (
                <li key={entry.reason}>
                  {reason(entry.reason)}
                  <span>{entry.count}</span>
                </li>
              ))}
            </ul>
          )}
          {search.releases.length > 0 && (
            <ul className="request-search-releases" aria-label="Releases">
              {search.releases.map((release, index) => (
                <li key={`${release.title}:${index}`} data-usable={release.usable || undefined}>
                  <span className="request-search-release-title">{release.title}</span>
                  <span>
                    {release.usable
                      ? `Score ${release.score}`
                      : reason(
                          release.reasons.find((code) => !code.endsWith("_matched")) ??
                            release.reasons[0] ??
                            "below_minimum_score",
                        )}
                    {release.size ? ` · ${formatBytes(release.size)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </li>
  );
}

export function RequestSearches({ api, request }: { api: Api; request: string }) {
  const [searches, setSearches] = useState<RequestSearch[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const load = () =>
      request_searches(api, { id: request }).then(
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
  }, [api, request]);
  return (
    <div className="request-searches">
      {error && searches && <ErrorNotice message={error} />}
      {error && !searches && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!searches && !error && <Spinner label="Loading" />}
      {searches && searches.length === 0 && <p className="assistant-empty">No searches yet.</p>}
      {searches && searches.length > 0 && (
        <ol>
          {searches.map((search, index) => (
            <SearchEntry key={search.id} search={search} open={index === 0} />
          ))}
        </ol>
      )}
      <AssistantHistory api={api} request={request} title="AI" />
    </div>
  );
}
