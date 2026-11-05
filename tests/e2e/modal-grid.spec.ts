import { test, expect } from "./fixtures";
import { checkModalGrid, modalGridFixture } from "./support/modal-grid";

test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

for (const screen of ["movies", "series"]) {
  for (const width of [1280, 390]) {
    test(`${screen} grid stays still under dialogs at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const unhandled = await modalGridFixture(page);
      await page.goto(`/${screen}`);
      await checkModalGrid(page, false);
      await checkModalGrid(page, true);
      expect(unhandled).toEqual([]);
    });
  }
}
