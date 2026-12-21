import {
  test,
  expect,
  type Page,
  openScreen,
  openSettingsPage,
  showAdvancedSettings,
} from "./fixtures";
import type { Download, Library, MediaRequest, components } from "@foxytail/contracts";
import AxeBuilder from "@axe-core/playwright";
import { uiFlowFixture } from "./support/ui-flow-fixture";

type DownloaderSettings = components["schemas"]["DownloaderSettings"];

async function navigate(page: Page, name: string) {
  await openScreen(page, name);
}

test("watchlist additions, removal and collection deletion keep their scope", async ({ page }) => {
  const { unhandled } = await uiFlowFixture(page);
  await page.goto("/");
  await navigate(page, "Collections");
  await page
    .getByRole("navigation", { name: "Saved views" })
    .getByRole("button", { name: "Watchlist" })
    .click();
  await page.getByRole("button", { name: "Add titles", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Add Nightfall", exact: true }).click();
  await expect(dialog.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  const watchlist = page.getByRole("list", { name: "Watchlist entries" });
  await expect(watchlist.getByRole("listitem")).toHaveCount(1);
  await watchlist.getByRole("button", { name: "More for Nightfall", exact: true }).click();
  await page.getByRole("menuitem", { name: "Remove from watchlist", exact: true }).click();
  await expect(watchlist.getByRole("listitem")).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Saved views" })
    .getByRole("button", { name: "Collections" })
    .click();
  await page.getByRole("button", { name: "Weekend films 2 items" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Delete collection", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Weekend films" })).toBeVisible();
  await page.getByRole("button", { name: "Delete collection", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete collection", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "No collections yet" })).toBeVisible();
  expect(unhandled).toEqual([]);
});

test("context menus stay title-scoped and manage collection cards", async ({ page }) => {
  const { unhandled } = await uiFlowFixture(page);
  await page.setViewportSize({ width: 1280, height: 560 });
  await page.goto("/");
  await navigate(page, "Movies");
  await page
    .getByRole("list", { name: "Movies" })
    .getByRole("button", { name: /^Nightfall/ })
    .click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Nightfall actions" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Play",
    "Details",
    "Add to favorites",
    "Mark as watched",
    "Add to watchlist",
    "Change artwork",
    "Delete files",
  ]);
  await page.evaluate(() => document.querySelector("main")!.dispatchEvent(new Event("scroll")));
  await expect(menu).toBeVisible();
  await page
    .getByRole("list", { name: "Movies" })
    .getByRole("button", { name: /^Nightfall/ })
    .evaluate((poster) => {
      let scroller = poster.parentElement;
      while (scroller && scroller.scrollHeight <= scroller.clientHeight)
        scroller = scroller.parentElement;
      (scroller ?? document.scrollingElement!).scrollBy(0, 120);
    });
  await expect(menu).toHaveCount(0);
  await navigate(page, "Collections");
  const card = page.getByRole("button", { name: "Weekend films 2 items", exact: true });
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
  const rename = page.getByRole("dialog", { name: "Rename collection", exact: true });
  await rename.getByLabel("Name", { exact: true }).fill("Weekend picks");
  await rename.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(rename).toHaveCount(0);
  const renamed = page.getByRole("button", { name: "Weekend picks 2 items", exact: true });
  await renamed.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Delete collection", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete collection", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "No collections yet" })).toBeVisible();
  expect(unhandled).toEqual([]);
});

for (const width of [1440, 390]) {
  test(`download queue, history and import dialogs fit at ${width}px`, async ({
    page,
  }, testInfo) => {
    const { unhandled } = await uiFlowFixture(page);
    const settings: DownloaderSettings = {
      host: "news.example.com",
      port: 563,
      username: "reader",
      hasPassword: true,
      connections: 10,
      tls: true,
      vpn: "wireguard",
      hasVpnSecret: true,
      keepFree: 20_000_000_000,
      state: "ready",
      publicAddress: "203.0.113.7",
    };
    const library: Library = {
      id: "films",
      name: "Films",
      kinds: ["movie"],
      folders: [
        {
          id: "films-folder",
          kind: "movie",
          section: "movies_tv",
          root: "/media/films",
          path: "/media/films/Movies/TV",
          available: true,
        },
      ],
      count: 4,
      available: true,
      protected: false,
      balanced: true,
    };
    const request: MediaRequest = {
      id: "requested-film",
      kind: "movie",
      title: "Nightfall",
      status: "monitoring",
      scope: { type: "title" },
      protected: false,
      automaticAcquisition: false,
      automatic: false,
      submissionPending: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const download: Download = {
      downloadId: "active",
      title: "Nightfall",
      status: "Downloading",
      percentage: 42,
      size: 7_400_000_000,
      downloaded: 3_108_000_000,
      speed: 24_000_000,
      requestId: request.id,
      acquisitionId: "acquisition",
      stale: false,
    };
    const importActions: unknown[] = [];
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname.replace("/api/v1", "");
      if (path === "/settings/downloader") await route.fulfill({ json: settings });
      else if (path === "/libraries")
        await route.fulfill({ json: { items: [library], nextCursor: null } });
      else if (path === "/requests")
        await route.fulfill({ json: { items: [request], nextCursor: null } });
      else if (path === "/downloads")
        await route.fulfill({
          json: {
            queue: [download],
            history: [
              {
                ...download,
                downloadId: "completed",
                status: "Completed",
                percentage: 100,
                importState: "needs_attention",
              },
              {
                ...download,
                title: "The Last Horizon",
                downloadId: "ready",
                status: "Completed",
                percentage: 100,
                importState: null,
              },
            ],
            submissions: [],
          },
        });
      else if (path === "/downloads/control") {
        importActions.push(route.request().postDataJSON());
        await route.fulfill({ json: { ok: true } });
      } else if (path === "/downloads/completed/import-review")
        await route.fulfill({
          json: {
            acquisitionId: "acquisition",
            requestId: request.id,
            title: request.title,
            libraryId: library.id,
            manifestHash: "a".repeat(64),
            canReinspect: true,
            scope: { type: "title" },
            episodes: [],
            files: [
              {
                fileIndex: 0,
                path: "Nightfall.mkv",
                fingerprint: "b".repeat(64),
                claims: { title: "Nightfall", duration: 7200, episodes: [], absoluteEpisodes: [] },
                subtitles: [],
              },
            ],
          },
        });
      else await route.fallback();
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await navigate(page, "Downloads");
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "42");
    await expect(page.getByRole("button", { name: "Pause download" })).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "WireGuard · 203.0.113.7" }),
    ).toBeVisible();
    await expect(page.getByText("24.0 MB/s").first()).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await expect(page.locator(".app-content > .page-transition")).toHaveCSS("overflow", "visible");
    await expect(page.getByRole("button", { name: "Pause download" })).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`downloads-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Upload NZB" }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("NZB file")).toBeVisible();
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath(`upload-${width}.png`) });
    await page.keyboard.press("Escape");
    await page
      .getByRole("navigation", { name: "Downloads" })
      .getByRole("button", { name: "History" })
      .click();
    await expect(page.getByRole("combobox")).toHaveCount(0);
    await page.getByRole("button", { name: "Import download", exact: true }).click();
    await expect.poll(() => importActions).toEqual([{ action: "import", downloadId: "ready" }]);
    await page.getByRole("button", { name: "Review import", exact: true }).click();
    dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Nightfall.mkv", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Review import", exact: true })).toHaveCount(0);
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`import-${width}.png`) });
    expect(unhandled).toEqual([]);
  });
}

test("library metadata and scan settings preserve changes until saved or discarded", async ({
  page,
}) => {
  const { unhandled } = await uiFlowFixture(page);
  await page.route("**/api/v1/libraries/films/metadata-policy", (route) =>
    route.fulfill({ json: { order: ["file", "tags", "nfo", "provider"], fields: {} } }),
  );
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await navigate(page, "Settings");
  await showAdvancedSettings(page);
  await openSettingsPage(page, "Libraries");
  await page.getByRole("button", { name: "Metadata sources", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("combobox", { name: "First choice", exact: true }).first(),
  ).toBeVisible();
  await dialog
    .getByRole("combobox", { name: "First choice", exact: true })
    .first()
    .selectOption("tags");
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(
    dialog.getByRole("combobox", { name: "First choice", exact: true }).first(),
  ).toHaveValue("tags");
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("button", { name: "Scan schedule", exact: true }).first().click();
  await dialog.getByLabel("Interval (minutes)").fill("45");
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Discard changes" }).click();
  expect(unhandled).toEqual([]);
});

test("request search selects an available provider without requiring metadata setup", async ({
  page,
}) => {
  const { unhandled } = await uiFlowFixture(page);
  await page.route(
    (url) => url.pathname === "/api/v1/title-providers",
    (route) =>
      route.fulfill({
        json: {
          items: [
            { id: "musicbrainz", name: "MusicBrainz", provider: "musicbrainz", kinds: ["music"] },
          ],
          nextCursor: null,
        },
      }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await navigate(page, "Requests");
  await page.getByRole("button", { name: "Request a title", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Media type", exact: true })).toHaveValue(
    "music",
  );
  await expect(dialog.getByRole("combobox", { name: "Search provider", exact: true })).toHaveCount(
    0,
  );
  await expect(dialog.getByRole("button", { name: "Search titles" })).toBeEnabled();
  await expect(dialog.getByLabel("Language")).toBeHidden();
  await dialog.getByRole("button", { name: "Search options" }).click();
  await expect(dialog.getByLabel("Language")).toBeVisible();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await dialog
    .getByRole("navigation", { name: "Request method" })
    .getByRole("button", { name: "Enter a title" })
    .click();
  await expect(dialog.getByLabel("Title", { exact: true })).toBeVisible();
  expect(unhandled).toEqual([]);
});

test("request options can recover from a failed load inside the dialog", async ({ page }) => {
  const { unhandled } = await uiFlowFixture(page);
  let attempts = 0;
  await page.route(
    (url) => url.pathname === "/api/v1/title-providers",
    async (route) => {
      if (++attempts === 1)
        await route.fulfill({ status: 503, json: { code: "service_unavailable" } });
      else await route.fulfill({ json: { items: [], nextCursor: null } });
    },
  );
  await page.goto("/");
  await navigate(page, "Requests");
  await page.getByRole("button", { name: "Request a title", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByRole("button", { name: "Retry request options", exact: true }).click();
  await expect(dialog.getByLabel("Title", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(attempts).toBe(2);
  expect(unhandled).toEqual([]);
});
