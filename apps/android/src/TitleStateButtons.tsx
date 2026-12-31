import { watchedLabels, type StatefulTitle } from "@foxytail/features";
import { Button } from "./controls";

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
  return (
    <>
      <Button
        label={watched ? labels.reset : labels.mark}
        icon="check"
        selected={watched}
        disabled={disabled}
        action={() => onWatched(!watched)}
      />
      <Button
        label={favorite ? "Remove from favorites" : "Add to favorites"}
        icon={favorite ? "favoriteFilled" : "favorite"}
        selected={favorite}
        disabled={disabled}
        action={() => onFavorite(!favorite)}
      />
      {onWatchlisted && (
        <Button
          label={watchlisted ? "Remove from watchlist" : "Add to watchlist"}
          icon={watchlisted ? "watchlistFilled" : "watchlist"}
          selected={watchlisted}
          disabled={disabled}
          action={() => onWatchlisted(!watchlisted)}
        />
      )}
      {started && !watched && (
        <Button
          label={labels.reset}
          icon="refresh"
          disabled={disabled}
          action={() => onWatched(false)}
        />
      )}
    </>
  );
}
