import type { Page } from "@playwright/test";
import { designFixture } from "./design-fixture";

export async function mobileFixture(page: Page) {
  const unhandled = await designFixture(page);
  const title = "The Long Journey Home Across the Northern Mountains";
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1", "");
    if (path === "/discover/genres")
      return route.fulfill({ json: [{ id: "12", name: "Adventure" }] });
    if (path === "/discover")
      return route.fulfill({
        json: {
          integration_id: "metadata",
          page: 1,
          total_pages: 1,
          items: [
            {
              id: "1",
              entity: "movie",
              kind: "movie",
              title,
              original_title: null,
              year: 2026,
              release_date: "2026-05-01",
              overview: "A journey through the mountains.",
              rating: 7.4,
              votes: 120,
              poster: null,
              backdrop: null,
              creators: [],
              format: null,
              genres: [12],
              original_language: "en",
              in_library: false,
              request: null,
            },
          ],
        },
      });
    if (path === "/integrations")
      return route.fulfill({
        json: [
          {
            id: "downloader",
            kind: "sabnzbd",
            name: "Home downloader",
            enabled: true,
            can_import: true,
          },
          {
            id: "second-downloader",
            kind: "sabnzbd",
            name: "Second downloader",
            enabled: true,
            can_import: true,
          },
        ],
      });
    if (path === "/requests")
      return route.fulfill({
        json: [
          {
            id: "mobile-request",
            title,
            kind: "movie",
            status: "monitoring",
            scope: { type: "title" },
            protected: false,
            profile_id: "layout-profile",
            created_at: "2026-11-05T10:00:00Z",
          },
        ],
      });
    if (path.endsWith("/queue") && path.startsWith("/integrations/"))
      return route.fulfill({
        json: {
          queue: [
            {
              nzo_id: "mobile-download",
              request_id: "mobile-request",
              title: "The.Long.Journey.Home.2026.2160p.WEB-DL.DDP5.1.HEVC-ExampleReleaseGroup",
              status: "Downloading",
              percentage: 42,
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
