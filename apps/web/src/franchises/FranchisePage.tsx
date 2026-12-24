import { useState, type RefObject } from "react";
import type { Api } from "@foxytail/sdk";
import type { FranchiseDetail, FranchisePart, Identity } from "@foxytail/contracts";
import {
  franchiseCountLabel,
  franchiseDiscoverItem,
  franchiseProgress,
  nextPart,
  orderedGroups,
  partState,
  partYear,
  type PartState,
  type TitleTarget,
} from "@foxytail/features";
import { DiscoverDetails } from "../DiscoverDetails";
import { DiscoverImageView } from "../DiscoverPoster";
import { ArtworkImage } from "../ArtworkImage";
import { Icon } from "../Icon";
import { TabIndicator } from "../TabIndicator";
import { FilterToggle } from "../TitleFilters";
import type { ReturnTo } from "../routes";
import { FranchiseAutoRequest } from "./FranchiseAutoRequest";

const orderStorage = (api: Api, id: string) =>
  `foxytail.watch-order.${api.identity?.profileId}.${id}`;

const stateLabels: Partial<Record<PartState, string>> = {
  started: "In progress",
  unavailable: "Not on disk",
  requested: "Requested",
  missing: "Not in library",
};

function releaseLabel(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function PartArt({ api, part }: { api: Api; part: FranchisePart }) {
  const artwork = part.movie?.artwork ?? part.series?.artwork;
  return (
    <span className="franchise-part-art" aria-hidden="true">
      <Icon name={part.entity === "movie" ? "movies" : "series"} />
      {artwork ? (
        <ArtworkImage api={api} artwork={artwork} />
      ) : (
        <DiscoverImageView api={api} file={part.poster} size="w185" />
      )}
    </span>
  );
}

export function FranchisePage({
  api,
  identity,
  detail,
  heading,
  run,
  busy,
  back,
  onOpenFranchise,
  openTitle,
  playMovie,
  playSeries,
  openRequests,
  openSettings,
  onRequested,
}: {
  api: Api;
  identity: Identity;
  detail: FranchiseDetail;
  heading: RefObject<HTMLHeadingElement | null>;
  run: (work: () => Promise<void>) => Promise<void>;
  busy: boolean;
  back: ReturnTo;
  onOpenFranchise: (id: string) => void;
  openTitle: (target: TitleTarget) => void;
  playMovie: (id: string) => Promise<void>;
  playSeries: (id: string) => Promise<void>;
  openRequests: () => void;
  openSettings: () => void;
  onRequested: () => void;
}) {
  const { franchise } = detail;
  const [orderKey, setOrderKey] = useState(
    () => localStorage.getItem(orderStorage(api, franchise.id)) ?? "release",
  );
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [requesting, setRequesting] = useState<FranchisePart | null>(null);
  const order = detail.orders.find((entry) => entry.key === orderKey) ?? detail.orders[0];
  const groups = orderedGroups(detail, order?.key ?? "release", ownedOnly);
  const next = nextPart(orderedGroups(detail, order?.key ?? "release"));
  const progress = franchiseProgress(franchise);
  const canRequest = !identity.child && Boolean(detail.integrationId);
  const chooseOrder = (key: string) => {
    setOrderKey(key);
    localStorage.setItem(orderStorage(api, franchise.id), key);
  };
  const play = (part: FranchisePart) =>
    void run(() =>
      part.movie
        ? playMovie(part.movie.id)
        : part.series
          ? playSeries(part.series.id)
          : Promise.resolve(),
    );
  const open = (part: FranchisePart) => {
    if (part.movie) openTitle({ type: "movie", id: part.movie.id });
    else if (part.series) openTitle({ type: "series", id: part.series.id });
    else if (canRequest) setRequesting(part);
  };
  let position = 0;
  return (
    <>
      <div className="detail-navigation">
        <button className="media-back button-with-icon" onClick={back.action}>
          <Icon name="back" />
          {back.label}
        </button>
      </div>
      <header className="franchise-hero">
        <DiscoverImageView
          api={api}
          file={franchise.backdrop}
          size="w1280"
          className="franchise-hero-backdrop"
        />
        <div className="franchise-hero-content">
          <h1 ref={heading} tabIndex={-1}>
            {franchise.name}
          </h1>
          <div className="franchise-progress">
            <span className="franchise-progress-track" aria-hidden="true">
              <span style={{ inlineSize: `${progress}%` }} />
            </span>
            <span>{franchiseCountLabel(franchise)}</span>
          </div>
          {detail.overview && <p className="media-overview">{detail.overview}</p>}
          <div className="media-playback">
            {next && (
              <button
                className="primary button-with-icon"
                disabled={busy || partState(next) === "unavailable"}
                onClick={() => play(next)}
              >
                <Icon name="play" filled />
                {franchise.started ? `Continue with ${next.title}` : `Start with ${next.title}`}
              </button>
            )}
            {identity.admin && detail.integrationId && (
              <FranchiseAutoRequest api={api} detail={detail} run={run} onSaved={onRequested} />
            )}
          </div>
          {detail.related.length > 0 && (
            <ul className="tag-list" aria-label="Related franchises">
              {detail.related.map((link) => (
                <li key={link.id}>
                  <button type="button" onClick={() => onOpenFranchise(link.id)}>
                    {link.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>
      <div className="franchise-toolbar">
        {detail.orders.length > 1 && (
          <nav className="view-tabs" aria-label="Watch order">
            <TabIndicator />
            {detail.orders.map((entry) => (
              <button
                key={entry.key}
                aria-current={entry.key === order?.key ? "page" : undefined}
                onClick={() => chooseOrder(entry.key)}
              >
                {entry.label}
              </button>
            ))}
          </nav>
        )}
        <FilterToggle
          label="In library"
          icon="library"
          pressed={ownedOnly}
          onChange={setOwnedOnly}
        />
      </div>
      {groups.map((group, index) => (
        <section
          key={`${order?.key}:${group.label ?? index}`}
          className="franchise-group"
          aria-label={group.label ?? franchise.name}
        >
          {group.label && <h2>{group.label}</h2>}
          <ol className="franchise-parts">
            {group.parts.map((part) => {
              position += 1;
              const state = partState(part);
              const year = partYear(part);
              const meta = [
                state === "upcoming" && part.releaseDate ? releaseLabel(part.releaseDate) : year,
                part.entity === "tv" ? "Series" : null,
                stateLabels[state],
              ].filter(Boolean);
              const playable = state === "owned" || state === "started" || state === "watched";
              return (
                <li
                  key={part.key}
                  className="franchise-part"
                  data-state={state}
                  data-next={part.key === next?.key || undefined}
                >
                  <span className="franchise-part-number" aria-hidden="true">
                    {position}
                  </span>
                  <button
                    type="button"
                    className="franchise-part-open"
                    disabled={busy || (!part.movie && !part.series && !canRequest)}
                    onClick={() => open(part)}
                  >
                    <PartArt api={api} part={part} />
                    <span className="franchise-part-text">
                      <strong>{part.title}</strong>
                      <span>{meta.join(" · ")}</span>
                    </span>
                  </button>
                  {state === "watched" && (
                    <span className="franchise-part-watched" title="Watched">
                      <Icon name="check" />
                    </span>
                  )}
                  {playable && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Play ${part.title}`}
                      disabled={busy}
                      onClick={() => play(part)}
                    >
                      <Icon name="play" filled />
                    </button>
                  )}
                  {state === "missing" && canRequest && (
                    <button
                      type="button"
                      className="button-with-icon"
                      disabled={busy}
                      onClick={() => setRequesting(part)}
                    >
                      <Icon name="plus" />
                      Request
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {requesting && detail.integrationId && (
        <DiscoverDetails
          api={api}
          identity={identity}
          item={franchiseDiscoverItem(requesting)}
          integration={detail.integrationId}
          kind={requesting.entity === "movie" ? "movie" : "series"}
          run={run}
          onClose={() => setRequesting(null)}
          onRequested={onRequested}
          openRequests={openRequests}
          openSettings={openSettings}
        />
      )}
    </>
  );
}
