import type { Page } from "@playwright/test";
import type { Collection, CollectionChoice, CollectionEntry } from "@foxytail/contracts";
import { designFixture } from "./design-fixture";

export async function uiFlowFixture(page: Page) {
  const unhandled = await designFixture(page, { adult: true, artwork: true });
  const collections: Collection[] = [
    {
      id: "weekend",
      library_id: "films",
      name: "Weekend films",
      entry_count: 2,
      revision: 1,
      protected: false,
    },
  ];
  const choices: CollectionChoice[] = ["The Long Journey Home", "Nightfall", "Northern Lights"].map(
    (title, index) => ({
      title,
      target: { type: "movie", id: `design-${index}` },
      kind: "movie",
      library_id: "films",
      protected: false,
      available: true,
      watchlisted: false,
    }),
  );
  const entries: Record<string, CollectionEntry[]> = {
    weekend: choices
      .slice(0, 2)
      .map((choice, index) => ({ id: `entry-${index}`, position: index, choice })),
  };
  const requests: {
    id: string;
    kind: string;
    title: string;
    status: string;
    protected: boolean;
    scope: { type: "title" };
  }[] = [];
  const playlists: {
    id: string;
    name: string;
    kind: string;
    revision: number;
    items: never[];
    has_more: boolean;
  }[] = [];
  let failCollection = false;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    const method = request.method();
    if (path === "/collections") {
      if (method === "POST") {
        if (failCollection) {
          failCollection = false;
          await route.fulfill({ status: 503, json: { error: "service_unavailable" } });
          return;
        }
        const input = request.postDataJSON();
        const collection: Collection = {
          id: `collection-${collections.length}`,
          name: input.name,
          library_id: input.library_id,
          entry_count: 0,
          revision: 1,
          protected: false,
        };
        collections.push(collection);
        entries[collection.id] = [];
        await route.fulfill({ json: collection });
      } else
        await route.fulfill({
          json: {
            items: collections.filter(
              (item) =>
                !url.searchParams.get("library_id") ||
                item.library_id === url.searchParams.get("library_id"),
            ),
            next_cursor: null,
          },
        });
    } else if (path === "/collections/choices") {
      await route.fulfill({
        json: {
          items: choices.filter(
            (choice) =>
              choice.kind === url.searchParams.get("kind") &&
              choice.title
                .toLowerCase()
                .includes((url.searchParams.get("query") ?? "").toLowerCase()),
          ),
          next_cursor: null,
        },
      });
    } else if (path.startsWith("/collections/")) {
      const id = path.split("/")[2]!;
      const collection = collections.find((entry) => entry.id === id)!;
      if (path.endsWith("/entries")) {
        if (method === "POST") {
          const action = request.postDataJSON().action;
          if (action.type === "add")
            entries[id]!.push({
              id: `entry-${entries[id]!.length}`,
              position: entries[id]!.length,
              choice: choices.find((choice) => choice.target.id === action.target.id)!,
            });
          else if (action.type === "remove")
            entries[id] = entries[id]!.filter((entry) => entry.id !== action.entry_id);
          else {
            const entry = entries[id]!.splice(
              entries[id]!.findIndex((entry) => entry.id === action.entry_id),
              1,
            )[0]!;
            entries[id]!.splice(
              entries[id]!.findIndex((entry) => entry.id === action.before_id),
              0,
              entry,
            );
          }
          collection.entry_count = entries[id]!.length;
          collection.revision++;
          await route.fulfill({ json: collection });
        } else await route.fulfill({ json: { collection, items: entries[id], next_cursor: null } });
      } else if (method === "PUT") {
        collection.name = request.postDataJSON().name;
        collection.revision++;
        await route.fulfill({ json: collection });
      } else if (method === "DELETE") {
        collections.splice(collections.indexOf(collection), 1);
        await route.fulfill({ json: {} });
      } else await route.fallback();
    } else if (path === "/watchlist") {
      if (method === "PUT") {
        const input = request.postDataJSON();
        choices.find((choice) => choice.target.id === input.target.id)!.watchlisted = input.saved;
        await route.fulfill({ json: {} });
      } else
        await route.fulfill({
          json: {
            items: choices
              .filter((choice) => choice.watchlisted)
              .map((choice) => ({ id: choice.target.id, choice })),
            next_cursor: null,
          },
        });
    } else if (path === "/requests") {
      if (method === "POST") {
        const input = request.postDataJSON();
        const result = {
          id: `request-${requests.length}`,
          kind: input.kind,
          title: input.title,
          status: "awaiting_approval",
          protected: false,
          scope: { type: "title" as const },
        };
        requests.push(result);
        await route.fulfill({ json: result });
      } else await route.fulfill({ json: requests });
    } else if (path === "/music/playlists") {
      if (method === "POST") {
        const result = {
          id: `playlist-${playlists.length}`,
          name: request.postDataJSON().name,
          kind: "manual",
          revision: 1,
          items: [],
          has_more: false,
        };
        playlists.push(result);
        await route.fulfill({ json: result });
      } else await route.fulfill({ json: { items: playlists, next_cursor: null } });
    } else if (path.startsWith("/music/playlists/"))
      await route.fulfill({ json: playlists.find((entry) => path.endsWith(entry.id)) });
    else if (/^\/movies\/[^/]+\/metadata-links$/.test(path))
      await route.fulfill({ json: { manual: false, imdb_id: null, tmdb_id: null } });
    else if (/^\/artwork\/[^/]+\/[^/]+\/selection$/.test(path))
      await route.fulfill({ json: { mode: "local", providers: [] } });
    else if (path === "/music/metadata/release/design-album")
      await route.fulfill({
        json: {
          kind: "release",
          id: "design-album",
          revision: 1,
          fields: { title: "Quiet Hours", year: 2025 },
          source_fields: { title: "Quiet Hours", year: 2025 },
          overrides: {},
        },
      });
    else await route.fallback();
  });
  return {
    unhandled,
    failNextCollection: () => {
      failCollection = true;
    },
  };
}
