import type { Api } from "@foxytail/sdk";
import type { FranchisePart } from "@foxytail/contracts";
import { partState, partYear, type PartState } from "@foxytail/features";
import { ArtworkImage } from "../ArtworkImage";
import { useContextMenu, type MenuAction } from "../ContextMenu";
import { DiscoverImageView } from "../DiscoverPoster";
import { Icon } from "../Icon";

const stateLabels: Partial<Record<PartState, string>> = {
  started: "In progress",
  unavailable: "Not on disk",
  requested: "Requested",
  missing: "Not in library",
};

const playableStates: readonly PartState[] = ["owned", "started", "watched"];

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

export function FranchisePartRow({
  api,
  part,
  position,
  next,
  busy,
  canRequest,
  onOpen,
  onPlay,
  onRequest,
}: {
  api: Api;
  part: FranchisePart;
  position: number;
  next: boolean;
  busy: boolean;
  canRequest: boolean;
  onOpen: () => void;
  onPlay: () => void;
  onRequest: () => void;
}) {
  const state = partState(part);
  const playable = playableStates.includes(state);
  const requestable = state === "missing" && canRequest;
  const context = useContextMenu(`${part.title} actions`, () => {
    const actions: (MenuAction | false)[] = [
      playable && { label: "Play", icon: "play", onSelect: onPlay },
      { label: "Details", icon: "info", onSelect: onOpen },
      requestable && { label: "Request", icon: "plus", onSelect: onRequest },
    ];
    return actions.filter((action) => action !== false);
  });
  const meta = [
    state === "upcoming" && part.releaseDate ? releaseLabel(part.releaseDate) : partYear(part),
    part.entity === "tv" ? "Series" : null,
    stateLabels[state],
  ].filter(Boolean);
  return (
    <li className="franchise-part" data-state={state} data-next={next || undefined}>
      <span className="franchise-part-number" aria-hidden="true">
        {position}
      </span>
      <button
        type="button"
        className="franchise-part-open"
        disabled={busy || (!part.movie && !part.series && !canRequest)}
        onClick={onOpen}
        {...context.triggerProps}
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
          onClick={onPlay}
        >
          <Icon name="play" filled />
        </button>
      )}
      {requestable && (
        <button type="button" className="button-with-icon" disabled={busy} onClick={onRequest}>
          <Icon name="plus" />
          Request
        </button>
      )}
      {context.menu}
    </li>
  );
}
