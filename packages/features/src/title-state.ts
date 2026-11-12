import { movies_state, television_state, type Api } from "@foxytail/sdk";
import type { BookProgress } from "@foxytail/contracts";

export type StatefulTitle = { type: "movie" | "series" | "book"; id: string };

export async function setTitleFavorite(api: Api, title: StatefulTitle, favorite: boolean) {
  if (title.type === "movie") return movies_state(api, { id: title.id }, { favorite });
  if (title.type === "series") return television_state(api, { id: title.id }, { favorite });
  await api.request(
    `/api/v1/items/${encodeURIComponent(title.id)}/favorite`,
    favorite ? "PUT" : "DELETE",
  );
}

export async function setTitleWatched(api: Api, title: StatefulTitle, watched: boolean) {
  if (title.type === "movie") return movies_state(api, { id: title.id }, { watched });
  if (title.type === "series") return television_state(api, { id: title.id }, { watched });
  const route = `/api/v1/books/${encodeURIComponent(title.id)}/progress`;
  if (watched)
    await api.request<BookProgress>(route, "PUT", { locator: "", fraction: 1, finished: true });
  else await api.request(route, "DELETE");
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
