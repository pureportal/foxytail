import type { Api } from "@foxytail/sdk";
import {
  recommendationActionLabels,
  recommendationCreator,
  recommendationPlayable,
  recommendationPoster,
  recommendationWatched,
  type RecommendationAction,
  type RecommendedTitle,
} from "@foxytail/features";
import { ArtworkImage } from "../ArtworkImage";
import { DiscoverImageView } from "../DiscoverPoster";
import { Icon } from "../Icon";

const placeholders = { movie: "movies", series: "series", book: "book", song: "music" } as const;
const actionIcons = { play: "play", open: "book", request: "plus" } as const;

export function AskArtwork({ api, pick }: { api: Api; pick: RecommendedTitle }) {
  const artwork = recommendationPoster(pick);
  return (
    <>
      <Icon name={placeholders[pick.kind]} />
      {artwork ? (
        <ArtworkImage api={api} artwork={artwork} />
      ) : pick.discover?.poster ? (
        <DiscoverImageView api={api} file={pick.discover.poster} size="w342" />
      ) : null}
    </>
  );
}

export function AskPick({
  api,
  pick,
  action,
  onAction,
  onOpen,
}: {
  api: Api;
  pick: RecommendedTitle;
  action: RecommendationAction;
  onAction: () => void;
  onOpen: (() => void) | null;
}) {
  const creator = recommendationCreator(pick);
  const label = recommendationActionLabels[action];
  return (
    <li className="ask-pick" data-kind={pick.kind} data-owned={pick.discover ? undefined : true}>
      <button
        type="button"
        className="ask-pick-art"
        aria-label={`Open ${pick.title}`}
        disabled={!onOpen}
        onClick={onOpen ?? undefined}
      >
        <AskArtwork api={api} pick={pick} />
        {recommendationWatched(pick) && (
          <span className="ask-pick-watched" title={pick.kind === "book" ? "Read" : "Watched"}>
            <Icon name="check" />
          </span>
        )}
      </button>
      <div className="ask-pick-body">
        <h3>
          {pick.title}
          {pick.year ? <span> {pick.year}</span> : null}
        </h3>
        {creator && <p className="ask-pick-creator">{creator}</p>}
        <p>{pick.reason}</p>
        <div className="ask-pick-actions">
          {action === "play" || action === "open" || action === "request" ? (
            <button
              type="button"
              className={action === "request" ? "button-with-icon" : "primary button-with-icon"}
              disabled={action === "play" && !recommendationPlayable(pick)}
              onClick={onAction}
            >
              <Icon name={actionIcons[action]} filled={action === "play"} />
              {label}
            </button>
          ) : (
            <span className="ask-pick-state">
              {action === "requested" && <Icon name="check" />}
              {label}
            </span>
          )}
        </div>
      </div>
    </li>
  );
}
