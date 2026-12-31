import { watchedLabels, type StatefulTitle } from "@foxytail/features";
import { Icon } from "./Icon";

export function TitleStateButtons({
  type,
  favorite,
  watched,
  started,
  watchlisted,
  disabled,
  onFavorite,
  onWatched,
  onWatchlisted,
}: {
  type: StatefulTitle["type"];
  favorite: boolean;
  watched: boolean;
  started: boolean;
  watchlisted?: boolean;
  disabled: boolean;
  onFavorite: (favorite: boolean) => void;
  onWatched: (watched: boolean) => void;
  onWatchlisted?: (watchlisted: boolean) => void;
}) {
  const labels = watchedLabels(type);
  const favoriteLabel = favorite ? "Remove from favorites" : "Add to favorites";
  const watchlistLabel = watchlisted ? "Remove from watchlist" : "Add to watchlist";
  return (
    <>
      <button
        className="icon-button"
        data-active={watched || undefined}
        aria-label={watched ? labels.reset : labels.mark}
        title={watched ? labels.reset : labels.mark}
        disabled={disabled}
        onClick={() => onWatched(!watched)}
      >
        <Icon name="check" />
      </button>
      <button
        className={`icon-button title-state-reset${started && !watched ? "" : " invisible"}`}
        aria-label={labels.reset}
        title={labels.reset}
        disabled={disabled}
        onClick={() => onWatched(false)}
      >
        <Icon name="replay" />
      </button>
      <button
        className="icon-button"
        aria-pressed={favorite}
        aria-label={favoriteLabel}
        title={favoriteLabel}
        disabled={disabled}
        onClick={() => onFavorite(!favorite)}
      >
        <Icon name="favorite" filled={favorite} />
      </button>
      {onWatchlisted && (
        <button
          className="icon-button"
          aria-pressed={Boolean(watchlisted)}
          aria-label={watchlistLabel}
          title={watchlistLabel}
          disabled={disabled}
          onClick={() => onWatchlisted(!watchlisted)}
        >
          <Icon name="watchlist" filled={watchlisted} />
        </button>
      )}
    </>
  );
}
