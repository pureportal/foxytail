import AxeBuilder from "@axe-core/playwright";
import type {
  FollowedSeries,
  HomeRow,
  Notification,
  RemoteCommand,
  RemoteReceiver,
  UpcomingEpisode,
} from "@foxytail/contracts";
import { expect, openScreen, test, type Page } from "./fixtures";
import { designFixture } from "./support/design-fixture";

const sizes = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];

async function answer(page: Page, path: string, reply: (method: string, body: unknown) => unknown) {
  await page.route(`**/api/v1${path}*`, async (route) => {
    const request = route.request();
    const json = reply(request.method(), request.postDataJSON());
    await route.fulfill(json === null ? { status: 204 } : { json });
  });
}

async function expectUsable(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations).toEqual([]);
}

for (const viewport of sizes) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test("people choose and order their Home rows", async ({ page }) => {
      const unhandled = await designFixture(page);
      let rows: HomeRow[] = [
        { kind: "continue_watching", hidden: false },
        { kind: "movies", hidden: false },
        { kind: "music", hidden: false },
        { kind: "collection", collectionId: "winter", name: "Winter evenings", hidden: true },
      ];
      await answer(page, "/settings/home", (method, body) => {
        if (method === "PUT")
          rows = (body as { rows: HomeRow[] }).rows.map((row) => ({
            ...row,
            name: row.kind === "collection" ? "Winter evenings" : null,
          }));
        return { rows };
      });
      await page.goto("/");
      const shelves = page.getByRole("region", { name: /^(Recently added|Winter evenings)/ });
      await expect(shelves).toHaveCount(2);
      await page.getByRole("button", { name: "Edit Home", exact: true }).click();
      const editor = page.getByRole("dialog", { name: "Edit Home" });
      await expect(editor.getByRole("checkbox")).toHaveCount(4);
      await expectUsable(page);
      await editor.getByRole("checkbox", { name: "Winter evenings" }).check();
      await editor.getByRole("button", { name: "Move Winter evenings up" }).click();
      await editor.getByRole("button", { name: "Move Winter evenings up" }).click();
      await editor.getByRole("checkbox", { name: "Recently added music" }).uncheck();
      await page.screenshot({ path: test.info().outputPath("edit-home.png") });
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await expect(editor).toBeHidden();
      await expect(shelves).toHaveCount(2);
      await expect(shelves.first()).toHaveAccessibleName("Winter evenings");
      await expect(shelves.last()).toHaveAccessibleName("Recently added movies");
      expect(rows.map(({ kind, hidden }) => [kind, hidden])).toEqual([
        ["continue_watching", false],
        ["collection", false],
        ["movies", false],
        ["music", true],
      ]);
      expect(unhandled).toEqual([]);
    });

    test("the inbox shows news and opens the title", async ({ page }) => {
      const unhandled = await designFixture(page);
      const entry = (id: string, fields: Partial<Notification>): Notification => ({
        id,
        kind: "ready",
        title: "Nightfall",
        text: "Ready to watch",
        createdAt: new Date(Date.now() - 3_600_000).toISOString(),
        read: false,
        ...fields,
      });
      const entries = [
        entry("news", {
          kind: "new_episode",
          title: "Northern Lights",
          text: "2 new episodes",
          seriesId: "design-series",
        }),
        entry("old", { movieId: "design-1", read: true }),
      ];
      let read = false;
      await answer(page, "/notifications/read", () => {
        read = true;
        return { marked: 1 };
      });
      await answer(page, "/notifications?limit", () => ({ items: entries, nextCursor: null }));
      await page.goto("/");
      await page.getByRole("button", { name: "Notifications, 1 new" }).click();
      const inbox = page.getByRole("dialog", { name: "Notifications" });
      await expect(inbox.getByRole("listitem")).toHaveCount(2);
      await expect.poll(() => read).toBe(true);
      await expectUsable(page);
      await page.screenshot({ path: test.info().outputPath("inbox.png") });
      await inbox.getByRole("button", { name: /Northern Lights/ }).click();
      await expect(inbox).toBeHidden();
      await expect(page.getByRole("heading", { name: "Northern Lights" }).first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
      expect(unhandled).toEqual([]);
    });

    test("an ending Claude sign-in is replaced with a one-year token", async ({ page }) => {
      await designFixture(page);
      const warning: Notification = {
        id: "sign-in",
        kind: "sign_in_ending",
        title: "Claude Code sign-in ends soon",
        text: "Sign in again by January 26",
        createdAt: new Date().toISOString(),
        read: false,
      };
      let token: unknown;
      const settings = () => ({
        cliEnabled: true,
        privateNetwork: false,
        tasks: [],
        providers: [
          {
            provider: "claude",
            kind: "cli",
            label: "Claude Code",
            vendor: "Anthropic",
            capabilities: ["text"],
            efforts: [],
            voices: [],
            apiKey: false,
            apiKeyRequired: false,
            baseUrl: null,
            defaultBaseUrl: null,
            regions: [],
            region: null,
            keySignIn: false,
            token: token !== undefined,
            status: {
              provider: "claude",
              ready: true,
              enabled: true,
              installed: true,
              version: "2.1.337",
              signedIn: true,
              account: null,
              plan: null,
              signInEndsAt: token ? "2028-01-16T00:00:00Z" : "2027-01-29T08:45:00Z",
              apiKey: false,
              baseUrl: null,
            },
            signIn: null,
          },
        ],
      });
      await answer(page, "/notifications?limit", () => ({ items: [warning], nextCursor: null }));
      await answer(page, "/notifications/read", () => ({ marked: 1 }));
      await answer(page, "/ai", () => ({
        autopilot: true,
        ready: false,
        signed_out: false,
        sign_in_ending: token ? null : { provider: "claude", renew_by: "2027-01-26" },
        speech: { state: "off", download_size: 0 },
      }));
      await answer(page, "/ai/settings", settings);
      await page.route("**/api/v1/ai/settings/providers/claude/token", async (route) => {
        const body = route.request().postDataJSON() as { token: string };
        if (body.token !== "sk-ant-oat01-example") {
          await route.fulfill({ status: 400, json: { error: "invalid_token" } });
          return;
        }
        ({ token } = body);
        await route.fulfill({ json: settings() });
      });
      await page.goto("/");
      await page.getByRole("button", { name: "Notifications, 1 new" }).click();
      await page.getByRole("button", { name: /Claude Code sign-in ends soon/ }).click();
      await expect(page).toHaveURL(/\/settings\/ai$/);
      const notice = page.getByRole("alert").filter({ hasText: "Sign in again by January 26." });
      await expect(notice).toBeVisible();
      const renew = page.getByRole("button", { name: "Sign in again", exact: true });
      await expect(renew).toBeVisible();
      await expectUsable(page);
      await page.screenshot({ path: test.info().outputPath("sign-in-ending.png") });
      const field = page.getByLabel("One-year token from claude setup-token");
      const save = page.getByRole("button", { name: "Save", exact: true });
      await field.fill("sk-ant-oat01-incomplete");
      await save.click();
      await expect(page.getByText("The token was rejected.")).toBeVisible();
      await field.fill("sk-ant-oat01-example");
      await save.click();
      await expect(page.getByText("The token was rejected.")).toHaveCount(0);
      await expect(notice).toHaveCount(0);
      await expect(renew).toHaveCount(0);
      await expect(field).toHaveValue("");
      expect(token).toBe("sk-ant-oat01-example");
    });

    test("Coming up lists what airs and stops following", async ({ page }) => {
      const unhandled = await designFixture(page);
      const today = new Date();
      const airDate = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
        .map((part) => String(part).padStart(2, "0"))
        .join("-");
      const upcoming: UpcomingEpisode[] = [
        {
          id: "next",
          tmdbId: "42",
          seriesId: "design-series",
          title: "Northern Lights",
          season: 2,
          number: 3,
          episodeTitle: "Dawn",
          airDate,
        },
      ];
      let followed: FollowedSeries[] = [
        { tmdbId: "42", seriesId: "design-series", title: "Northern Lights" },
        { tmdbId: "43", title: "Harbour Nights" },
      ];
      await answer(page, "/upcoming-episodes", () => ({ items: upcoming, nextCursor: null }));
      await answer(page, "/followed-series?limit", () => ({ items: followed, nextCursor: null }));
      await answer(page, "/followed-series/43", () => {
        followed = followed.slice(0, 1);
        return null;
      });
      await page.goto("/");
      await openScreen(page, "Coming up");
      await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
      await expect(page.getByText("Season 2, episode 3 · Dawn")).toBeVisible();
      await expectUsable(page);
      await page.screenshot({ path: test.info().outputPath("coming-up.png") });
      const following = page.getByRole("region", { name: "Following", exact: true });
      await following.getByRole("button", { name: "Unfollow Harbour Nights" }).click();
      await expect(following.getByRole("listitem")).toHaveCount(1);
      expect(unhandled).toEqual([]);
    });

    test("a TV is controlled from this device", async ({ page }) => {
      const unhandled = await designFixture(page);
      const playback: NonNullable<RemoteReceiver["playback"]> = {
        itemId: "one",
        title: "The Long Journey Home",
        source: { type: "movie", movieId: "design-0", resume: true },
        position: 600,
        duration: 7200,
        paused: false,
        volume: 40,
        hasNext: true,
        hasPrevious: false,
        audio: [
          { id: "1", label: "English", selected: true },
          { id: "2", label: "German", selected: false },
        ],
        subtitles: [{ id: "3", label: "English", selected: false }],
      };
      const commands: RemoteCommand[] = [];
      await answer(page, "/remote-receivers", () => ({
        items: [{ id: "tv", name: "Living room", local: true, playback }],
        nextCursor: null,
      }));
      await page.route("**/api/v1/remote-receivers/tv/commands", async (route) => {
        const { command } = route.request().postDataJSON() as { command: RemoteCommand };
        commands.push(command);
        if (command.type === "pause") playback.paused = true;
        await route.fulfill({ json: {} });
      });
      await page.goto("/");
      await page.getByRole("button", { name: "Play on TV", exact: true }).click();
      await page.getByRole("button", { name: /^Living room/ }).click();
      const controls = page.getByRole("region", { name: "Controls for Living room" });
      await controls.getByRole("button", { name: "Pause", exact: true }).click();
      await expect(controls.getByRole("button", { name: "Play", exact: true })).toBeVisible();
      await controls.getByRole("slider", { name: "Volume" }).press("ArrowRight");
      await controls.getByRole("combobox", { name: "Audio" }).selectOption("German");
      await controls.getByRole("combobox", { name: "Subtitles" }).selectOption("English");
      await controls.getByRole("button", { name: "Next", exact: true }).click();
      await expect(controls.getByRole("button", { name: "Previous", exact: true })).toBeDisabled();
      await expectUsable(page);
      expect(
        await controls
          .getByRole("button")
          .evaluateAll((buttons) =>
            buttons
              .filter((button) => button.scrollWidth > button.clientWidth)
              .map((button) => button.textContent),
          ),
      ).toEqual([]);
      await page.screenshot({ path: test.info().outputPath("remote.png") });
      await expect
        .poll(() => commands)
        .toEqual([
          { type: "pause" },
          { type: "volume", level: 41 },
          { type: "audio", track: "2" },
          { type: "subtitles", track: "3" },
          { type: "next" },
        ]);
      expect(unhandled).toEqual([]);
    });
  });
}
