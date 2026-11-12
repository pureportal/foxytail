import { watchedLabels, type StatefulTitle } from "@foxytail/features";
import { Icon } from "./Icon";

export function TitleStateButtons({
  type,
  favorite,
  watched,
  started,
  disabled,
  onFavorite,
  onWatched,
}: {
  type: StatefulTitle["type"];
  favorite: boolean;
  watched: boolean;
  started: boolean;
  disabled: boolean;
  onFavorite: (favorite: boolean) => void;
  onWatched: (watched: boolean) => void;
}) {
  const labels = watchedLabels(type);
  return (
    <>
      {!watched && (
        <button className="button-with-icon" disabled={disabled} onClick={() => onWatched(true)}>
          <Icon name="check" />
          {labels.mark}
        </button>
      )}
      {(watched || started) && (
        <button className="button-with-icon" disabled={disabled} onClick={() => onWatched(false)}>
          <Icon name="replay" />
          {labels.reset}
        </button>
      )}
      <button
        className="icon-button title-favorite"
        aria-pressed={favorite}
        aria-label={favorite ? "Remove from favorites" : "Add to favorites"}
        disabled={disabled}
        onClick={() => onFavorite(!favorite)}
      >
        <Icon name="favorite" filled={favorite} />
      </button>
    </>
  );
}
