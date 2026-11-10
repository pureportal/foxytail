import type { Book, BookPage, CatalogSection, Item, MediaRequest } from "@foxytail/contracts";
import { catalog_items, type Api } from "@foxytail/sdk";
import { requestGroup } from "./acquisition-status.ts";

export const homeShelfSections = [
  "movies",
  "series",
  "music",
  "books",
] as const satisfies readonly CatalogSection[];

export type HomeShelf = { section: (typeof homeShelfSections)[number]; items: Item[] };

export type RequestSummary = { active: number; attention: number; approval: number };

export type HomeContent = {
  shelves: HomeShelf[];
  reading: Book[];
  requests: RequestSummary | null;
};

const shelfSize = 20;

export function requestSummary(requests: readonly MediaRequest[]): RequestSummary {
  const summary: RequestSummary = { active: 0, attention: 0, approval: 0 };
  for (const request of requests) {
    const group = requestGroup(request);
    if (group === "active" || group === "attention" || group === "approval") summary[group]++;
  }
  return summary;
}

export async function loadHome(
  api: Api,
  { requests }: { requests: boolean },
): Promise<HomeContent> {
  const [shelves, reading, requestList] = await Promise.all([
    Promise.all(
      homeShelfSections.map(async (section) => ({
        section,
        items: (
          await catalog_items(api, { section, sort: "added", group_titles: true, limit: shelfSize })
        ).items,
      })),
    ),
    api.request<BookPage>(`/api/v1/books?status=in_progress&sort=recent&limit=${shelfSize}`),
    requests ? api.request<MediaRequest[]>("/api/v1/requests") : null,
  ]);
  return {
    shelves: shelves.filter((shelf) => shelf.items.length > 0),
    reading: reading.items,
    requests: requestList && requestSummary(requestList),
  };
}
