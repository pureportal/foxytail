import type { Book, BookPage, CatalogSection, Item, RequestSummary } from "@foxytail/contracts";
import {
  catalog_continue_watching,
  catalog_items,
  requests_summary,
  type Api,
} from "@foxytail/sdk";

export const homeShelfSections = [
  "movies",
  "series",
  "music",
  "books",
] as const satisfies readonly CatalogSection[];

export type HomeShelf = { section: (typeof homeShelfSections)[number]; items: Item[] };

export type HomeContent = {
  shelves: HomeShelf[];
  reading: Book[];
  requests: RequestSummary | null;
};

const shelfSize = 20;

let recentHome: { scope: string; content: HomeContent } | null = null;
let recentContinueWatching: { scope: string; items: Item[] } | null = null;

function homeScope(api: Api, requests: boolean) {
  const identity = api.identity;
  return identity
    ? [
        api.origin,
        identity.profile_id,
        identity.permissions_version,
        identity.unlocked,
        requests,
      ].join("|")
    : null;
}

export function cachedContinueWatching(api: Api) {
  const scope = homeScope(api, false);
  return scope && recentContinueWatching?.scope === scope ? recentContinueWatching.items : [];
}

export async function loadContinueWatching(api: Api) {
  const scope = homeScope(api, false);
  const items = await catalog_continue_watching(api);
  if (scope) recentContinueWatching = { scope, items };
  return items;
}

export function cachedHome(api: Api, { requests }: { requests: boolean }) {
  const scope = homeScope(api, requests);
  return scope && recentHome?.scope === scope ? recentHome.content : null;
}

export async function loadHome(
  api: Api,
  { requests }: { requests: boolean },
): Promise<HomeContent> {
  const scope = homeScope(api, requests);
  const [shelves, reading, requestCounts] = await Promise.all([
    Promise.all(
      homeShelfSections.map(async (section) => ({
        section,
        items: (
          await catalog_items(api, { section, sort: "added", group_titles: true, limit: shelfSize })
        ).items,
      })),
    ),
    api.request<BookPage>(`/api/v1/books?status=in_progress&sort=recent&limit=${shelfSize}`),
    requests ? requests_summary(api) : null,
  ]);
  const content = {
    shelves: shelves.filter((shelf) => shelf.items.length > 0),
    reading: reading.items,
    requests: requestCounts,
  };
  if (scope) recentHome = { scope, content };
  return content;
}
