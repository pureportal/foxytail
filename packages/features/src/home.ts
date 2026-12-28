import type {
  Book,
  BookPage,
  HomeRow,
  HomeRowKind,
  Item,
  RequestSummary,
} from "@foxytail/contracts";
import {
  allPages,
  get_home_layout,
  get_request_summary,
  list_continue_watching,
  list_new_episodes,
  search_library,
  update_home_layout,
  type Api,
} from "@foxytail/sdk";

export type HomeRowContent = { row: HomeRow; items: Item[]; books: Book[] };

export type HomeContent = {
  rows: HomeRowContent[];
  requests: RequestSummary | null;
  empty: boolean;
};

const rowSize = 20;

export const homeRowLabels: Record<Exclude<HomeRowKind, "collection">, string> = {
  continue_watching: "Continue watching",
  reading: "Continue reading",
  new_episodes: "New episodes",
  watchlist: "Watchlist",
  movies: "Recently added movies",
  series: "Recently added series",
  music: "Recently added music",
  books: "Recently added books",
};

let recentHome: { scope: string; content: HomeContent } | null = null;
let recentContinueWatching: { scope: string; items: Item[] } | null = null;

function homeScope(api: Api, requests: boolean) {
  const identity = api.identity;
  return identity
    ? [
        api.origin,
        identity.profileId,
        identity.permissionsVersion,
        identity.unlocked,
        requests,
      ].join("|")
    : null;
}

export function homeRowLabel(row: HomeRow) {
  return row.kind === "collection" ? (row.name ?? "") : homeRowLabels[row.kind];
}

export function homeRowKey(row: HomeRow) {
  return row.collectionId ?? row.kind;
}

export function seriesEpisode(item: Item) {
  const series = typeof item.metadata.series_title === "string" ? item.metadata.series_title : null;
  return {
    series,
    episode:
      series && item.title.startsWith(`${series} — `)
        ? item.title.slice(series.length + 3)
        : item.title,
  };
}

export function movedHomeRow(rows: readonly HomeRow[], from: number, to: number) {
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  if (!moved) return next;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}

export async function loadHomeRows(api: Api) {
  return (await get_home_layout(api)).rows;
}

export async function saveHomeRows(api: Api, rows: readonly HomeRow[]) {
  return (
    await update_home_layout(api, {
      rows: rows.map(({ kind, collectionId, hidden }) => ({ kind, collectionId, hidden })),
    })
  ).rows;
}

export function cachedContinueWatching(api: Api) {
  const scope = homeScope(api, false);
  return scope && recentContinueWatching?.scope === scope ? recentContinueWatching.items : [];
}

export async function loadContinueWatching(api: Api) {
  const scope = homeScope(api, false);
  const items = await allPages((query) => list_continue_watching(api, query));
  if (scope) recentContinueWatching = { scope, items };
  return items;
}

export function cachedHome(api: Api, { requests }: { requests: boolean }) {
  const scope = homeScope(api, requests);
  return scope && recentHome?.scope === scope ? recentHome.content : null;
}

async function rowItems(api: Api, { kind, collectionId }: HomeRow): Promise<Item[]> {
  const listed = { sort: "listed", groupTitles: true, limit: rowSize } as const;
  switch (kind) {
    case "continue_watching":
    case "reading":
      return [];
    case "new_episodes":
      return (await list_new_episodes(api, { limit: rowSize })).items;
    case "watchlist":
      return (await search_library(api, { ...listed, watchlist: true })).items;
    case "collection":
      return collectionId ? (await search_library(api, { ...listed, collectionId })).items : [];
    default:
      return (
        await search_library(api, {
          section: kind,
          sort: "added",
          groupTitles: true,
          limit: rowSize,
        })
      ).items;
  }
}

export async function loadHome(
  api: Api,
  { requests }: { requests: boolean },
): Promise<HomeContent> {
  const scope = homeScope(api, requests);
  const [layout, requestCounts] = await Promise.all([
    loadHomeRows(api),
    requests ? get_request_summary(api) : null,
  ]);
  const rows = await Promise.all(
    layout
      .filter((row) => !row.hidden)
      .map(async (row): Promise<HomeRowContent> => {
        const [items, books] = await Promise.all([
          rowItems(api, row),
          row.kind === "reading"
            ? api
                .request<BookPage>(`/api/v1/books?status=in_progress&sort=recent&limit=${rowSize}`)
                .then((page) => page.items)
            : [],
        ]);
        return { row, items, books };
      }),
  );
  const filled = rows.filter(({ items, books }) => items.length + books.length > 0);
  const content = {
    rows: rows.filter((entry) => entry.row.kind === "continue_watching" || filled.includes(entry)),
    requests: requestCounts,
    empty: filled.length === 0 && layout.every((row) => !row.hidden),
  };
  if (scope) recentHome = { scope, content };
  return content;
}
