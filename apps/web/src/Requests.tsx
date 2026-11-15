import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ManualRequestDraft,
  ReleaseSubmission,
  formatBytes,
  isBookKind,
  isVideoKind,
  itemTitles,
  languageName,
  releaseFacts,
  resolutionLabel,
  skippedFileText,
  requestGroup,
  requestGroupLabels,
  requestAssistantNote,
  requestProgress,
  requestQuotaMessage,
  requestStages,
  type RequestGroup,
  type TitleTarget,
} from "@foxytail/features";
import {
  requests_detail,
  requests_quota,
  request_automatic_acquisition_disable,
  type Api,
} from "@foxytail/sdk";
import type { Identity, MediaRequest, Item, RequestQuotaUsage } from "@foxytail/contracts";
import { ReleaseReview } from "./ReleaseReview";
import { RequestSearches } from "./RequestSearches";
import { RequestComposer } from "./RequestComposer";
import { ActionDialog } from "./ActionDialog";
import { Modal } from "./Modal";
import { Icon, type IconName } from "./Icon";
import { RequestEpisodes } from "./RequestEpisodes";
import { FilterSelect, TitleFilters } from "./TitleFilters";
import { DiscoverImageView } from "./DiscoverPoster";
import "./requests.css";

const kindLabels: Record<string, string> = {
  movie: "Movies",
  series: "Series",
  anime: "Anime",
  music: "Music",
  book: "Books",
  children: "Children's books",
  comic: "Comics",
  manga: "Manga",
  adult: "Protected",
};
function mediaAction(kind: string): { icon: IconName; label: string } {
  if (isBookKind(kind)) return { icon: "book", label: "Open book" };
  if (kind === "music") return { icon: "music", label: "Open album" };
  return { icon: "movies", label: "View media" };
}

function RequestTitles({ items, open }: { items: Item[]; open: (target: TitleTarget) => void }) {
  const titles = itemTitles(items);
  if (!titles.length) return <p>Media unavailable. Ask an administrator to check the library.</p>;
  return (
    <ul className="request-media-list" aria-label="Available media">
      {titles.map(({ target, title }) => (
        <li key={`${target.type}:${target.id}`}>
          <span className="request-media-title">{title}</span>
          <button
            type="button"
            className="primary request-play-button"
            onClick={() => open(target)}
          >
            Open
          </button>
        </li>
      ))}
    </ul>
  );
}

function RequestProgressView({ request }: { request: MediaRequest }) {
  const progress = requestProgress(request);
  const note = requestAssistantNote(request);
  const closed = request.status === "cancelled" || request.status === "rejected";
  return (
    <div className="request-progress" data-attention={progress.attention || undefined}>
      <div className="request-progress-label">
        <span className="request-status">{progress.label}</span>
        {progress.percentage !== null && <span>{Math.round(progress.percentage)}%</span>}
      </div>
      {!closed && (
        <ol className="request-progress-steps">
          {requestStages.map((stage, index) => (
            <li
              key={stage}
              data-state={
                index < progress.step || request.status === "available"
                  ? "done"
                  : index === progress.step
                    ? "active"
                    : "pending"
              }
              style={
                index === progress.step && progress.percentage !== null
                  ? ({ "--step-progress": `${progress.percentage}%` } as CSSProperties)
                  : undefined
              }
            >
              {stage}
            </li>
          ))}
        </ol>
      )}
      {progress.detail && <p className="request-progress-detail">{progress.detail}</p>}
      {note && (
        <p className="request-assistant-note">
          <Icon name="sparkles" />
          {note}
        </p>
      )}
    </div>
  );
}

export function Requests({
  api,
  identity,
  run,
  play,
  openTitle,
  discover,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => void;
  openTitle: (target: TitleTarget) => void;
  discover?: () => void;
}) {
  const [review, setReview] = useState<string | null>(null);
  const [searches, setSearches] = useState<MediaRequest | null>(null);
  const [episodes, setEpisodes] = useState<string | null>(null);
  const [disabling, setDisabling] = useState<string | null>(null);
  const [requests, setRequests] = useState<MediaRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [quota, setQuota] = useState<RequestQuotaUsage | null>(null);
  const [selected, setSelected] = useState<{ id: string; items: Item[] | null } | null>(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<RequestGroup | "">("");
  const [kind, setKind] = useState("");
  const generation = useRef(0);
  const manualDraft = useMemo(() => new ManualRequestDraft(api), [api]);
  const submissions = useMemo(() => new Map<string, ReleaseSubmission>(), [api]);
  const submission = useCallback(
    (request: string) => {
      let model = submissions.get(request);
      if (!model) {
        model = new ReleaseSubmission(api, request);
        submissions.set(request, model);
      }
      return model;
    },
    [api, submissions],
  );
  useEffect(
    () => () => {
      generation.current++;
      for (const model of submissions.values()) model.clear();
      manualDraft.clear();
    },
    [submissions, manualDraft],
  );
  const refresh = useCallback(async () => {
    const scope = generation.current;
    const [result, quota] = await Promise.all([
      api.request<MediaRequest[]>("/api/v1/requests"),
      requests_quota(api),
    ]);
    if (scope === generation.current) {
      setRequests(result);
      setQuota(quota);
      setLoaded(true);
    }
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    for (const request of requests) {
      if (!request.submission_operation_id) continue;
      const model = submission(request.id);
      if (model.getSnapshot().running) continue;
      void run(async () => {
        if (await model.follow(request.submission_operation_id!)) await refresh();
      });
    }
  }, [requests, submission, run, refresh]);
  const watching = requests.some((request) => !["cancelled", "rejected"].includes(request.status));
  const kinds = [...new Set(requests.map((request) => request.kind))].filter(
    (value) => value in kindLabels,
  );
  const search = query.trim().toLocaleLowerCase();
  const visible = requests.filter(
    (request) =>
      (!search || request.title.toLocaleLowerCase().includes(search)) &&
      (!group || requestGroup(request) === group) &&
      (!kind || request.kind === kind),
  );
  const clearFilters = () => {
    setQuery("");
    setGroup("");
    setKind("");
  };
  useEffect(() => {
    if (!watching) return;
    let pending = false;
    let active = true;
    const timer = setInterval(() => {
      if (pending || document.hidden) return;
      pending = true;
      void run(async () => {
        try {
          const requests = await api.request<MediaRequest[]>("/api/v1/requests");
          if (active) setRequests(requests);
        } finally {
          pending = false;
        }
      });
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [watching, api, run]);
  return (
    <section className="requests-page">
      <div className="requests-heading">
        <h1>Requests</h1>
        <div className="actions">
          <ActionDialog label="Request a title" icon="plus" primary>
            {(close) => (
              <RequestComposer
                api={api}
                model={manualDraft}
                run={run}
                created={async () => {
                  await refresh();
                  close();
                }}
              />
            )}
          </ActionDialog>
          <button
            className="icon-button"
            aria-label="Refresh requests"
            onClick={() => {
              manualDraft.dismissError();
              void run(refresh);
            }}
          >
            <Icon name="refresh" />
          </button>
        </div>
      </div>
      {requestQuotaMessage(quota) && <p role="status">{requestQuotaMessage(quota)}</p>}
      {requests.length > 0 && (
        <TitleFilters
          label="Requests"
          searchLabel="Search requests"
          query={query}
          onQuery={setQuery}
          onSearch={() => undefined}
          active={[group, kind].filter(Boolean).length}
          onClear={() => {
            setGroup("");
            setKind("");
          }}
        >
          <FilterSelect
            label="Status"
            value={group}
            options={[["", "Any status"], ...Object.entries(requestGroupLabels)]}
            onChange={(value) => setGroup(value as RequestGroup | "")}
          />
          {kinds.length > 1 && (
            <FilterSelect
              label="Type"
              value={kind}
              options={[
                ["", "All types"],
                ...kinds.map((value) => [value, kindLabels[value]!] as const),
              ]}
              onChange={setKind}
            />
          )}
        </TitleFilters>
      )}
      {loaded && !requests.length && (
        <div className="empty-state">
          <Icon name="requests" />
          <h2>No requests yet</h2>
          {discover && (
            <button className="primary requests-empty-action" onClick={discover}>
              Discover titles
            </button>
          )}
        </div>
      )}
      {requests.length > 0 && !visible.length && (
        <div className="empty-state">
          <h2>No matching requests</h2>
          <button onClick={clearFilters}>Clear filters</button>
        </div>
      )}
      {searches && (
        <Modal
          title={`Search history for ${searches.title}`}
          className="release-modal"
          onClose={() => setSearches(null)}
        >
          <RequestSearches api={api} request={searches.id} />
        </Modal>
      )}
      <ul className="request-list">
        {visible.map((request) => (
          <li key={request.id} data-request-id={request.id}>
            <div
              className="request-card"
              data-closed={["cancelled", "rejected"].includes(request.status) || undefined}
            >
              <DiscoverImageView
                api={api}
                file={request.poster}
                size="w185"
                className="request-card-poster"
              />
              <div className="request-card-body">
                <div className="request-card-heading">
                  <h2>
                    {request.title}
                    {request.year ? ` (${request.year})` : ""}
                  </h2>
                  {request.scope.type === "season" && <span>Season {request.scope.season}</span>}
                  {request.scope.type === "episode" && (
                    <span>
                      Season {request.scope.season}, episode {request.scope.episode}
                    </span>
                  )}
                  {request.scope.type === "absolute_episode" && (
                    <span>Absolute episode {request.scope.episode}</span>
                  )}
                  {request.resolution && <span>{resolutionLabel(request.resolution)}</span>}
                  {request.upgrade_of && <span>Upgrade</span>}
                  {(request.languages ?? []).length > 0 && (
                    <span>
                      {request.languages!.map((code) => languageName(code) || code).join(", ")}
                    </span>
                  )}
                </div>
                <RequestProgressView request={request} />
                {request.episode_summary && (
                  <p className="request-episode-summary">
                    {request.episode_summary.available} of {request.episode_summary.total} episodes
                  </p>
                )}
                {request.download?.release_title && (
                  <p className="request-release" title={request.download.release_title}>
                    {request.download.library && <span>{request.download.library}</span>}
                    {formatBytes(request.download.release_size) && (
                      <span>{formatBytes(request.download.release_size)}</span>
                    )}
                    {releaseFacts(request.download.traits).map((fact) => (
                      <span key={fact}>{fact}</span>
                    ))}
                  </p>
                )}
                {(request.download?.skipped ?? []).length > 0 && (
                  <details className="request-skipped">
                    <summary>{request.download!.skipped!.length} files skipped</summary>
                    <ul>
                      {request.download!.skipped!.map((file) => (
                        <li key={file.path}>
                          <span>{file.path}</span>
                          <span>{skippedFileText[file.reason] ?? file.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </div>
            <div className="request-card-actions">
              {(request.scope.type === "season" || request.episode_summary) && (
                <button
                  aria-expanded={episodes === request.id}
                  onClick={() => setEpisodes((value) => (value === request.id ? null : request.id))}
                >
                  {episodes === request.id ? "Close episodes" : "View episodes"}
                </button>
              )}
              {identity.admin &&
                request.automatic_acquisition &&
                request.status !== "available" && (
                  <button
                    disabled={disabling !== null}
                    onClick={() =>
                      void run(async () => {
                        setDisabling(request.id);
                        try {
                          await request_automatic_acquisition_disable(api, { id: request.id });
                          setReview(null);
                          await refresh();
                        } finally {
                          setDisabling(null);
                        }
                      })
                    }
                  >
                    Disable automatic downloads
                  </button>
                )}
              {(request.status === "available" ||
                ["episodes_pending", "media_pending", "languages_pending"].includes(
                  request.reason ?? "",
                )) &&
                !(
                  selected?.id === request.id &&
                  selected.items?.length === 1 &&
                  (request.kind === "movie" || request.kind === "adult")
                ) && (
                  <button
                    className="button-with-icon"
                    onClick={() => {
                      setSelected({ id: request.id, items: null });
                      void run(async () => {
                        const detail = await requests_detail(api, { id: request.id });
                        const titles = itemTitles(detail.items);
                        if (!isVideoKind(request.kind) && titles.length === 1) {
                          openTitle(titles[0]!.target);
                          return;
                        }
                        setSelected((selected) =>
                          selected?.id === request.id
                            ? { ...selected, items: detail.items }
                            : selected,
                        );
                      });
                    }}
                  >
                    <Icon name={mediaAction(request.kind).icon} />
                    {mediaAction(request.kind).label}
                  </button>
                )}
              {selected?.id === request.id &&
                selected.items &&
                (!isVideoKind(request.kind) ? (
                  <RequestTitles items={selected.items} open={openTitle} />
                ) : selected.items.length === 1 &&
                  (request.kind === "movie" || request.kind === "adult") ? (
                  <button
                    type="button"
                    autoFocus
                    className="primary button-with-icon request-play-button"
                    onClick={() => play(selected.items![0]!)}
                  >
                    <Icon name="play" filled />
                    Play
                  </button>
                ) : selected.items.length ? (
                  <ul className="request-media-list" aria-label="Available media">
                    {selected.items.map((item) => (
                      <li key={item.id}>
                        <span className="request-media-title">{item.title}</span>
                        <button
                          type="button"
                          className="primary button-with-icon request-play-button"
                          onClick={() => play(item)}
                        >
                          <Icon name="play" filled />
                          Play
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Playback unavailable. Ask an administrator to check the library.</p>
                ))}
              {identity.admin && request.activity?.last_search_at && (
                <button type="button" onClick={() => setSearches(request)}>
                  Search history
                </button>
              )}
              {identity.admin && request.status === "monitoring" && (
                <>
                  <button
                    disabled={request.submission_pending && !request.submission_operation_id}
                    onClick={() =>
                      setReview((selected) => (selected === request.id ? null : request.id))
                    }
                  >
                    {review === request.id ? "Close releases" : "Find releases"}
                  </button>
                  {review === request.id && (
                    <Modal
                      title={`Releases for ${request.title}`}
                      className="release-modal"
                      onClose={() => setReview(null)}
                    >
                      <ReleaseReview
                        api={api}
                        request={request}
                        run={run}
                        updated={refresh}
                        submission={submission(request.id)}
                        queue={async (release) => {
                          if (await submission(request.id).submit(release)) await refresh();
                        }}
                        cancel={async () => {
                          if (await submission(request.id).cancel()) await refresh();
                        }}
                      />
                    </Modal>
                  )}
                </>
              )}
              {identity.admin && request.status === "awaiting_approval" && (
                <>
                  <button
                    onClick={() =>
                      void run(async () => {
                        await api.request(`/api/v1/requests/${request.id}`, "PATCH", {
                          status: "monitoring",
                        });
                        await refresh();
                      })
                    }
                  >
                    Approve
                  </button>
                  <button
                    onClick={() =>
                      void run(async () => {
                        await api.request(`/api/v1/requests/${request.id}`, "PATCH", {
                          status: "rejected",
                        });
                        await refresh();
                      })
                    }
                  >
                    Reject
                  </button>
                </>
              )}
              {identity.admin && request.status === "needs_attention" && (
                <button
                  onClick={() =>
                    void run(async () => {
                      await api.request(`/api/v1/requests/${request.id}`, "PATCH", {
                        status: "monitoring",
                      });
                      await refresh();
                    })
                  }
                >
                  Resume request
                </button>
              )}
              {["awaiting_approval", "monitoring", "needs_attention"].includes(request.status) && (
                <button
                  onClick={() =>
                    void run(async () => {
                      await api.request(`/api/v1/requests/${request.id}`, "PATCH", {
                        status: "cancelled",
                      });
                      await refresh();
                    })
                  }
                >
                  Cancel request
                </button>
              )}
            </div>
            {episodes === request.id && <RequestEpisodes api={api} id={request.id} run={run} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
