import { useState } from "react";
import {
  ReleaseSubmission,
  formatBytes,
  isBookKind,
  isVideoKind,
  itemTitles,
  languageName,
  offersReleaseChoice,
  releaseFacts,
  requestActions,
  requestAge,
  requestKindLabels,
  requestOrigin,
  requestRelease,
  resolutionLabel,
  skippedFileText,
  type TitleTarget,
} from "@foxytail/features";
import {
  approve_request,
  cancel_request,
  control_download,
  get_request,
  reject_request,
  retry_request,
  type Api,
} from "@foxytail/sdk";
import type { Identity, Item, MediaRequest } from "@foxytail/contracts";
import { ActionDialog } from "./ActionDialog";
import { useConfirm } from "./Confirmation";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon, type IconName } from "./Icon";
import { Modal } from "./Modal";
import { ReleaseReview } from "./ReleaseReview";
import { RequestEpisodes } from "./RequestEpisodes";
import { RequestImport } from "./RequestImport";
import { RequestProgressView } from "./RequestProgress";
import { RequestSearches } from "./RequestSearches";

const pendingMedia = ["episodes_pending", "media_pending", "languages_pending"];
const cancellable = ["awaiting_approval", "monitoring", "needs_attention"];

function mediaAction(kind: string): { icon: IconName; label: string } {
  if (isBookKind(kind)) return { icon: "book", label: "Open book" };
  if (kind === "music") return { icon: "music", label: "Open album" };
  return { icon: "movies", label: "View media" };
}

function scopeLabel(scope: MediaRequest["scope"]) {
  if (scope.type === "season") return `Season ${scope.season}`;
  if (scope.type === "episode") return `Season ${scope.season}, episode ${scope.episode}`;
  if (scope.type === "absolute_episode") return `Absolute episode ${scope.episode}`;
  return null;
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

function PlayableMedia({
  request,
  items,
  play,
  open,
}: {
  request: MediaRequest;
  items: Item[];
  play: (item: Item) => void;
  open: (target: TitleTarget) => void;
}) {
  if (!isVideoKind(request.kind)) return <RequestTitles items={items} open={open} />;
  if (!items.length) return <p>Playback unavailable. Ask an administrator to check the library.</p>;
  return (
    <ul className="request-media-list" aria-label="Available media">
      {items.map((item) => (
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
  );
}

export function RequestCard({
  api,
  identity,
  request,
  submission,
  run,
  refresh,
  play,
  openTitle,
}: {
  api: Api;
  identity: Identity;
  request: MediaRequest;
  submission: ReleaseSubmission;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  play: (item: Item) => void;
  openTitle: (target: TitleTarget) => void;
}) {
  const confirm = useConfirm();
  const [panel, setPanel] = useState<"episodes" | "releases" | "searches" | null>(null);
  const [media, setMedia] = useState<Item[] | null>(null);
  const admin = identity.admin;
  const closed = ["cancelled", "rejected"].includes(request.status);
  const release = requestRelease(request);
  const origin = requestOrigin(request);
  const scope = scopeLabel(request.scope);
  const languages = (request.languages ?? []).map((code) => languageName(code) || code);
  const download = request.download;
  const facts = download?.releaseTitle ? releaseFacts(download.traits) : [];
  const reason = request.reason ?? "";
  const actions = requestActions(request);
  const showsMedia = request.status === "available" || pendingMedia.includes(reason);
  const singleVideo = media?.length === 1 && (request.kind === "movie" || request.kind === "adult");

  const transition = (change: (api: Api, parameters: { id: string }) => Promise<unknown>) =>
    run(async () => {
      await change(api, { id: request.id });
      await refresh();
    });

  const openMedia = () => {
    setMedia(null);
    void run(async () => {
      const detail = await get_request(api, { id: request.id });
      const titles = itemTitles(detail.items);
      if (!isVideoKind(request.kind) && titles.length === 1) {
        openTitle(titles[0]!.target);
        return;
      }
      setMedia(detail.items);
    });
  };

  const checkAgain = () =>
    run(async () => {
      await control_download(api, { action: "reinspect", downloadId: download!.downloadId! });
      await refresh();
    });

  const searchAgain = async () => {
    if (
      !actions.discardsDownload ||
      (await confirm("Delete the downloaded files and look for another release?", "Search again"))
    )
      await transition(retry_request);
  };

  const cancel = async () => {
    if (await confirm(`Stop downloading ${request.title}?`, "Cancel request"))
      await transition(cancel_request);
  };

  return (
    <li className="request-item" data-request-id={request.id}>
      <article className="request-card" data-closed={closed || undefined}>
        <DiscoverImageView
          api={api}
          file={request.poster}
          size="w185"
          className="request-card-poster"
        />
        <div className="request-card-body">
          <header className="request-card-heading">
            <h2>
              {request.title}
              {request.year ? <span className="request-year"> ({request.year})</span> : null}
            </h2>
            <ul className="request-tags">
              {release && (
                <li className="request-tag" data-upcoming>
                  <Icon name="calendar" />
                  {release.label}
                </li>
              )}
              {scope && <li className="request-tag">{scope}</li>}
              {request.resolution && (
                <li className="request-tag">{resolutionLabel(request.resolution)}</li>
              )}
              {languages.length > 0 && <li className="request-tag">{languages.join(", ")}</li>}
            </ul>
          </header>
          <RequestProgressView request={request} />
          {request.episodeSummary && (
            <p className="request-episode-summary">
              {request.episodeSummary.available} of {request.episodeSummary.total} episodes
            </p>
          )}
          {download?.releaseTitle && (
            <p className="request-release" title={download.releaseTitle}>
              {formatBytes(download.releaseSize) && (
                <span>{formatBytes(download.releaseSize)}</span>
              )}
              {facts.map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
            </p>
          )}
          {(download?.skipped ?? []).length > 0 && (
            <details className="request-skipped">
              <summary>{download!.skipped!.length} files skipped</summary>
              <ul>
                {download!.skipped!.map((file) => (
                  <li key={file.path}>
                    <span>{file.path}</span>
                    <span>{skippedFileText[file.reason] ?? file.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="request-meta">
            {origin && (
              <span data-automatic={request.automatic || undefined}>
                <Icon name={request.automatic ? "sparkles" : "user"} />
                {origin}
              </span>
            )}
            {requestKindLabels[request.kind] && <span>{requestKindLabels[request.kind]}</span>}
            <span title={new Date(request.updatedAt).toLocaleString()}>
              Updated {requestAge(request.updatedAt)}
            </span>
          </p>
        </div>
      </article>
      <div className="request-card-actions">
        {admin && request.status === "awaiting_approval" && (
          <>
            <button className="primary" onClick={() => void transition(approve_request)}>
              Approve
            </button>
            <button
              onClick={() =>
                void transition((api, parameters) => reject_request(api, parameters, {}))
              }
            >
              Reject
            </button>
          </>
        )}
        {admin && actions.reviewFiles && (
          <ActionDialog label="Review files" primary>
            {(close) => (
              <RequestImport
                api={api}
                request={request}
                download={download!.downloadId!}
                run={run}
                changed={async () => {
                  await refresh();
                  close();
                }}
              />
            )}
          </ActionDialog>
        )}
        {admin && actions.checkAgain && (
          <button
            className={actions.reviewFiles ? undefined : "primary"}
            onClick={() => void checkAgain()}
          >
            Check again
          </button>
        )}
        {admin && actions.retryImport && (
          <button className="primary" onClick={() => void transition(retry_request)}>
            Retry import
          </button>
        )}
        {admin && actions.searchAgain && (
          <button
            className={
              actions.checkAgain || request.status === "monitoring" ? undefined : "primary"
            }
            onClick={() => void searchAgain()}
          >
            Search again
          </button>
        )}
        {showsMedia && !(media && singleVideo) && (
          <button className="button-with-icon" onClick={openMedia}>
            <Icon name={mediaAction(request.kind).icon} />
            {mediaAction(request.kind).label}
          </button>
        )}
        {media && singleVideo && (
          <button
            type="button"
            autoFocus
            className="primary button-with-icon request-play-button"
            onClick={() => play(media[0]!)}
          >
            <Icon name="play" filled />
            Play
          </button>
        )}
        {admin && offersReleaseChoice(request) && (
          <button className="primary" onClick={() => setPanel("releases")}>
            Choose release
          </button>
        )}
        {(request.scope.type === "season" || request.episodeSummary) && (
          <button
            aria-expanded={panel === "episodes"}
            onClick={() => setPanel((value) => (value === "episodes" ? null : "episodes"))}
          >
            Episodes
          </button>
        )}
        {admin && request.activity?.lastSearchAt && (
          <button type="button" onClick={() => setPanel("searches")}>
            Search history
          </button>
        )}
        {cancellable.includes(request.status) && (
          <button className="request-cancel" onClick={() => void cancel()}>
            Cancel request
          </button>
        )}
        {media && !singleVideo && (
          <PlayableMedia request={request} items={media} play={play} open={openTitle} />
        )}
      </div>
      {panel === "episodes" && <RequestEpisodes api={api} id={request.id} run={run} />}
      {panel === "searches" && (
        <Modal
          title={`Search history for ${request.title}`}
          className="release-modal"
          onClose={() => setPanel(null)}
        >
          <RequestSearches api={api} request={request} />
        </Modal>
      )}
      {panel === "releases" && (
        <Modal
          title={`Releases for ${request.title}`}
          className="release-modal"
          onClose={() => setPanel(null)}
        >
          <ReleaseReview
            api={api}
            request={request}
            run={run}
            updated={refresh}
            submission={submission}
            queue={async (release) => {
              if (await submission.submit(release)) await refresh();
            }}
            cancel={async () => {
              if (await submission.cancel()) await refresh();
            }}
          />
        </Modal>
      )}
    </li>
  );
}
