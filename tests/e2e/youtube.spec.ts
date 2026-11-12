import { test, expect, type Page } from "./fixtures";
import { youtubeFixture } from "./support/youtube-fixture";

async function expectNoSidewaysScroll(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}

test("YouTube signs in with a code and plays videos inside Foxytail", async ({ page }) => {
  await youtubeFixture(page);
  await page.goto("/youtube");
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await expect(page.getByRole("button", { name: "Copy code WXYZ-KLMN" })).toBeVisible();
  await expect(page.getByRole("link", { name: "google.com/device" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy code and open Google" })).toBeVisible();
  await expect(page.getByRole("img", { name: "QR code for the sign-in page" })).toBeVisible();

  const feed = page.getByRole("region", { name: "New from subscriptions" });
  await expect(feed.getByRole("button", { name: "Morning focus mix", exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await expect(feed.getByRole("list", { name: "Today" })).toBeVisible();
  await expect(feed.getByRole("list", { name: "Yesterday" })).toBeVisible();
  await expect(
    page
      .getByRole("list", { name: "Continue watching" })
      .getByRole("button", { name: "Restoring a 1989 handheld console", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("list", { name: "Continue watching" })).toContainText("min left");
  await expect(page.locator(".yt-account > summary")).toBeInViewport();
  await expectNoSidewaysScroll(page);

  await feed.getByRole("button", { name: "Morning focus mix", exact: true }).click();
  await expect(page).toHaveURL(/\/youtube\/watch\?v=vid00000000$/);
  const player = page.locator(".yt-player iframe");
  await expect(player).toHaveAttribute("src", /^https:\/\/www\.youtube\.com\/embed\/vid00000000\?/);
  await expect(player).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  await expect(page.getByRole("heading", { name: "Morning focus mix", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "4:10 Coffee" })).toBeVisible();
  await expect(page.getByRole("link", { name: "https://example.com/support" })).toBeVisible();

  await page.getByRole("button", { name: "Subscribe", exact: true }).click();
  await expect(page.getByRole("button", { name: "Subscribed", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Like", exact: true }).click();
  await expect(page.getByRole("button", { name: "Like", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.locator(".yt-watch-channel").click();
  await expect(page).toHaveURL(/\/youtube\/channel\?id=UC00abcdefghijklmnopqrst$/);
  await expect(page.getByRole("heading", { name: "Lofi Workshop", level: 1 })).toBeVisible();
  await expect(page.getByText("@lofiworkshop · 1.3M subscribers · 320 videos")).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Search YouTube or paste a link" });
  await page.locator("body").press("/");
  await expect(search).toBeFocused();
  await search.fill("https://youtu.be/vid00000000?t=4m10s");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/youtube\/watch\?v=vid00000000&t=250$/);
  await expect(page.locator(".yt-player iframe")).toHaveAttribute("src", /start=250/);

  await search.fill("lofi");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/youtube\/results\?q=lofi$/);
  await expect(
    page.getByRole("list", { name: "Channels" }).getByRole("button", { name: /Lofi Workshop/ }),
  ).toBeVisible();
});

test("YouTube rows scroll inside the page on phones", async ({ page }) => {
  await youtubeFixture(page, { signedIn: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/youtube");
  await expect(page.getByRole("list", { name: "Popular" })).toBeVisible();
  await expect(page.locator(".yt-account > summary")).toBeInViewport();
  await expectNoSidewaysScroll(page);
  await page.goto("/youtube/watch?v=vid00000000");
  await expect(page.getByRole("heading", { name: "Morning focus mix", level: 1 })).toBeVisible();
  await expectNoSidewaysScroll(page);
});
