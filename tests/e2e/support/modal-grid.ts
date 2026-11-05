import { expect, type Page } from "@playwright/test";
import { layoutFixture } from "./layout-fixture.ts";

export async function modalGridFixture(page: Page) {
  const unhandled = await layoutFixture(page, { adult: true });
  const rows = Array.from({ length: 60 }, (_, index) => ({
    id: `grid-${index}`,
    library_id: "films",
    title: `Title ${String(index + 1).padStart(2, "0")}`,
    year: 2025,
    external_ids: {},
    genres: [],
    protected: false,
    watched: false,
    available_count: 0,
    edition_count: 0,
    version_count: 0,
    kind: "series",
    episode_count: 8,
    watched_count: 0,
  }));
  await page.route(/\/api\/v1\/(movies|television\/series)\?/, (route) =>
    route.fulfill({ json: { items: rows, next_cursor: null } }),
  );
  return unhandled;
}

export async function gridGeometry(page: Page) {
  return page.evaluate(() => ({
    width: document.querySelector(".media-grid")!.getBoundingClientRect().width,
    scrollY: window.scrollY,
    cards: [...document.querySelectorAll(".media-grid > li")].slice(0, 8).map((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      return { x, y, width, height };
    }),
  }));
}

export async function checkModalGrid(page: Page, scrolled: boolean) {
  await expect(page.locator(".media-grid > li")).toHaveCount(60);
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".media-grid").evaluate(async (grid) => {
    await Promise.allSettled(
      grid.getAnimations({ subtree: true }).map((animation) => animation.finished),
    );
  });
  await page.evaluate((scrolled) => window.scrollTo(0, scrolled ? 650 : 0), scrolled);
  const before = await gridGeometry(page);
  for (const name of ["Appearance", "Unlock protected libraries"]) {
    const trigger = page.getByRole("button", { name, exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name, exact: true });
    await expect(dialog).toBeVisible();
    expect(await gridGeometry(page), `${name} opening shifts the grid`).toEqual(before);
    await page.mouse.wheel(0, 450);
    expect((await gridGeometry(page)).scrollY).toBe(before.scrollY);
    if (name === "Appearance") {
      await dialog
        .getByRole("button", { name: scrolled ? "Ember" : "Midnight", exact: true })
        .click();
      expect(await gridGeometry(page), "Changing the theme shifts the grid").toEqual(before);
    }
    if (name === "Unlock protected libraries") {
      const pin = dialog.getByLabel("PIN", { exact: true });
      await expect(pin).toBeFocused();
      await pin.fill("0000");
      await dialog.getByRole("button", { name: "Unlock", exact: true }).click();
      await expect(dialog.getByRole("alert")).toBeVisible();
      expect(await gridGeometry(page), "PIN errors shift the grid").toEqual(before);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await gridGeometry(page), `${name} closing shifts the grid`).toEqual(before);
  }
}
