import type { Page } from "@playwright/test";
import { designFixture } from "./design-fixture";

export async function mobileFixture(page: Page) {
  const unhandled = await designFixture(page);
  const title = "The Long Journey Home Across the Northern Mountains";
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1", "");
    if (path === "/genres")
      return route.fulfill({
        json: { items: [{ id: "12", name: "Adventure" }], nextCursor: null },
      });
    if (path === "/featured-titles")
      return route.fulfill({
        json: {
          integrationId: "metadata",
          nextCursor: null,
          items: [
            {
              id: "1",
              entity: "movie",
              kind: "movie",
              title,
              originalTitle: null,
              year: 2026,
              releaseDate: "2026-05-01",
              overview: "A journey through the mountains.",
              rating: 7.4,
              votes: 120,
              poster: null,
              backdrop: null,
              creators: [],
              format: null,
              genres: [12],
              originalLanguage: "en",
              inLibrary: false,
              request: null,
            },
          ],
        },
      });
    if (path === "/requests")
      return route.fulfill({
        json: {
          items: [
            {
              id: "mobile-request",
              title,
              kind: "movie",
              status: "monitoring",
              scope: { type: "title" },
              protected: false,
              profileId: "layout-profile",
              createdAt: "2026-11-05T10:00:00Z",
              updatedAt: "2026-11-05T10:00:00Z",
            },
          ],
          nextCursor: null,
        },
      });
    if (path === "/downloads")
      return route.fulfill({
        json: {
          queue: [
            {
              acquisitionId: "mobile-acquisition",
              downloadId: "mobile-download",
              requestId: "mobile-request",
              title: "The.Long.Journey.Home.2026.2160p.WEB-DL.DDP5.1.HEVC-ExampleReleaseGroup",
              status: "Downloading",
              percentage: 42,
              downloaded: 4_200_000_000,
              size: 10_000_000_000,
              speed: 12_000_000,
              stale: false,
            },
          ],
          history: [],
          submissions: [],
        },
      });
    await route.fallback();
  });
  return unhandled;
}
