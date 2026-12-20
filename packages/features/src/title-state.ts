import {
  add_favorite,
  delete_book_progress,
  remove_favorite,
  update_book_progress,
  update_movie_state,
  update_series_state,
  type Api,
} from "@foxytail/sdk";

export type StatefulTitle = { type: "movie" | "series" | "book"; id: string };

export async function setTitleFavorite(api: Api, title: StatefulTitle, favorite: boolean) {
  if (title.type === "movie") return update_movie_state(api, { id: title.id }, { favorite });
  if (title.type === "series") return update_series_state(api, { id: title.id }, { favorite });
  if (favorite) await add_favorite(api, { id: title.id });
  else await remove_favorite(api, { id: title.id });
}

export async function setTitleWatched(api: Api, title: StatefulTitle, watched: boolean) {
  if (title.type === "movie") return update_movie_state(api, { id: title.id }, { watched });
  if (title.type === "series") return update_series_state(api, { id: title.id }, { watched });
  if (watched)
    await update_book_progress(api, { id: title.id }, { locator: "", fraction: 1, finished: true });
  else await delete_book_progress(api, { id: title.id });
}

export function watchedLabels(type: StatefulTitle["type"]) {
  return type === "book"
    ? { mark: "Mark as finished", reset: "Mark as unread" }
    : { mark: "Mark as watched", reset: "Reset watch state" };
}

export type TitleStateChoice = { label: string; kind: "favorite" | "watched"; value: boolean };

export function titleStateChoices(
  type: StatefulTitle["type"],
  state: { favorite: boolean; watched: boolean | null; started: boolean },
): TitleStateChoice[] {
  const labels = watchedLabels(type);
  return [
    {
      label: state.favorite ? "Remove from favorites" : "Add to favorites",
      kind: "favorite",
      value: !state.favorite,
    },
    ...(state.watched !== true
      ? [{ label: labels.mark, kind: "watched", value: true } as const]
      : []),
    ...(state.watched !== false || state.started
      ? [{ label: labels.reset, kind: "watched", value: false } as const]
      : []),
  ];
}
