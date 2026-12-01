import { test, expect, openScreen, openRequestForm } from "./fixtures";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

function movieIndexer(title: string, nzb: string) {
  const secret = randomUUID();
  const queries: string[] = [];
  const grabs: string[] = [];
  const dotted = title.replaceAll(" ", ".");
  const item = (guid: string, name: string, password = false) =>
    `<item><title>${name}</title><guid>${guid}</guid><n:attr name="category" value="2040"/><n:attr name="size" value="1500000000"/>${password ? '<n:attr name="password" value="1"/>' : ""}</item>`;
  const server = createServer((request, response) => {
    const url = new URL(request.url!, "http://fixture.invalid");
    response.setHeader("Content-Type", "application/xml");
    if (url.searchParams.get("apikey") !== secret) {
      response.writeHead(400).end("<error code='100'/>");
      return;
    }
    const kind = url.searchParams.get("t");
    if (kind === "caps") {
      response.end(
        "<caps><limits max='100' default='50'/><searching><search available='yes' supportedParams='q'/><movie-search available='yes' supportedParams='q'/></searching><categories><category id='2000' name='Movies'><subcat id='2040' name='HD'/></category></categories></caps>",
      );
      return;
    }
    if (kind === "get") {
      grabs.push(url.searchParams.get("id") ?? "");
      response.setHeader("Content-Type", "application/x-nzb");
      response.end(nzb);
      return;
    }
    const query = url.searchParams.get("q") ?? "";
    queries.push(`${kind}|${query}`);
    const items =
      query === "Uncut parody"
        ? item("custom", `${dotted}.Uncut.720p.WEB.x264-GRP`)
        : item("dvdrip", `${dotted}.DVDRip.XviD-GRP`) +
          item("locked", `${dotted}.1080p.BluRay.x264-LOCKED`, true);
    const total = items.split("<item>").length - 1;
    response.end(
      `<rss xmlns:n="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel><n:response offset="0" total="${total}"/>${items}</channel></rss>`,
    );
  });
  return new Promise<{
    url: string;
    secret: string;
    queries: string[];
    grabs: string[];
    close: () => void;
  }>((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        secret,
        queries,
        grabs,
        close: () => {
          server.close();
          server.closeAllConnections();
        },
      }),
    ),
  );
}

test("owners pick a release below the minimum and search their own words", async ({ page }) => {
  const title = `Parody ${randomUUID().replace(/[^a-f]/g, "")}`;
  const indexer = await movieIndexer(
    title,
    await readFile("crates/server/tests/fixtures/valid.nzb", "utf8"),
  );
  let disableIndexer = async () => {};
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    const created = await page.request.post("/api/v1/integrations", {
      headers,
      data: {
        kind: "newznab",
        name: "Movie indexer",
        base_url: indexer.url,
        secret: indexer.secret,
      },
    });
    expect(created.status()).toBe(200);
    const indexerId = (await created.json()).id;
    disableIndexer = async () => {
      const disabled = await page.request.patch(`/api/v1/integrations/${indexerId}`, {
        headers,
        data: { enabled: false },
      });
      expect(disabled.status()).toBe(204);
    };
    const folder = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "movies", title);
    await mkdir(folder, { recursive: true });
    const library = await page.request.post("/api/v1/libraries", {
      headers,
      data: { name: `Movies ${title}`, managed: true, folders: [{ kind: "movie", path: folder }] },
    });
    expect(library.status()).toBe(200);
    await openScreen(page, "Requests");
    const requestForm = await openRequestForm(page);
    await requestForm.getByLabel("Title", { exact: true }).fill(title);
    await requestForm.getByRole("combobox", { name: "Type", exact: true }).selectOption("movie");
    await requestForm.getByRole("button", { name: "Request", exact: true }).click();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    const review = page.getByRole("region", {
      name: `Releases for ${title}`,
      exact: true,
    });
    await review.getByRole("combobox", { name: "Indexer", exact: true }).selectOption(indexerId);
    await review.getByRole("combobox", { name: "Resolution", exact: true }).selectOption("1080");
    await review.getByRole("button", { name: "Search releases", exact: true }).click();
    const dvdrip = review.locator("li").filter({
      has: page.getByRole("heading", {
        name: `${title.replaceAll(" ", ".")}.DVDRip.XviD-GRP`,
      }),
    });
    const locked = review.locator("li").filter({
      has: page.getByRole("heading", {
        name: `${title.replaceAll(" ", ".")}.1080p.BluRay.x264-LOCKED`,
      }),
    });
    await expect(dvdrip.getByRole("button", { name: "Select release", exact: true })).toBeEnabled();
    await expect(
      locked.getByRole("button", { name: "Select release", exact: true }),
    ).toBeDisabled();
    await dvdrip.getByRole("button", { name: "Select release", exact: true }).click();
    const target = review.getByRole("form", {
      name: `${title.replaceAll(" ", ".")}.DVDRip.XviD-GRP`,
      exact: true,
    });
    await expect(target.getByText(/Below the lowest accepted quality/)).toBeVisible();
    await expect(target.getByText(/title/i)).toHaveCount(0);
    const submitted = page.waitForResponse(
      (response) =>
        response.url().includes("/releases/") &&
        response.url().endsWith("/submit") &&
        response.request().method() === "POST",
    );
    await target.getByRole("button", { name: "Download anyway", exact: true }).click();
    expect((await submitted).status()).toBe(202);
    await page
      .getByRole("dialog", { name: `Releases for ${title}`, exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(row.getByRole("button", { name: "Choose release", exact: true })).toHaveCount(0);
    await expect.poll(() => indexer.grabs, { timeout: 30000 }).toEqual(["dvdrip"]);
    expect(indexer.queries).not.toContain("search|Uncut parody");

    const second = `${title} again`;
    const againForm = await openRequestForm(page);
    await againForm.getByLabel("Title", { exact: true }).fill(second);
    await againForm.getByRole("combobox", { name: "Type", exact: true }).selectOption("movie");
    await againForm.getByRole("button", { name: "Request", exact: true }).click();
    const againRow = page.locator("li").filter({
      has: page.getByRole("heading", { name: second, exact: true }),
    });
    await againRow.getByRole("button", { name: "Choose release", exact: true }).click();
    const againReview = page.getByRole("region", {
      name: `Releases for ${second}`,
      exact: true,
    });
    await againReview
      .getByRole("combobox", { name: "Indexer", exact: true })
      .selectOption(indexerId);
    await againReview
      .getByRole("searchbox", { name: "Search for", exact: true })
      .fill("  Uncut parody ");
    await againReview.getByRole("button", { name: "Search releases", exact: true }).click();
    await expect(
      againReview.getByRole("heading", {
        name: `${title.replaceAll(" ", ".")}.Uncut.720p.WEB.x264-GRP`,
        exact: true,
      }),
    ).toBeVisible();
    expect(indexer.queries).toContain("search|Uncut parody");
  } finally {
    await disableIndexer();
    indexer.close();
  }
});
