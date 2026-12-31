import { expect, test } from "./fixtures";
import type { AmbientSettings } from "../../packages/features/src/ambient-light.ts";
import { frameSegments, proportionalFrame } from "../../packages/features/src/ambient-layout.ts";
import { desktopFixture } from "./support/desktop-fixture";
import { layoutShifts, recordLayoutShifts } from "./support/layout-shifts";

test.use({ viewport: { width: 1280, height: 860 } });

const strip: AmbientSettings = {
  enabled: true,
  mode: "foxytail",
  brightness: 80,
  smoothingMs: 0,
  delayMs: 0,
  blackBars: true,
  controllers: [
    {
      id: "living-room",
      name: "Living room TV",
      host: "192.168.1.40",
      ledCount: 100,
      rgbw: false,
      segments: frameSegments(proportionalFrame(100)),
    },
  ],
};

test("a new strip is found and arranged by pointing at its lights", async ({ page }, testInfo) => {
  const desktop = await desktopFixture(page);
  await desktop.openAmbientLight();
  await page.getByRole("button", { name: "Add strip", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add LED strip", exact: true });
  await expect(add.getByRole("button", { name: /Living room TV/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("add-strip.png") });
  await add.getByRole("button", { name: /Living room TV/ }).click();

  const guide = page.getByRole("dialog", { name: "Living room TV", exact: true });
  await expect(guide.getByRole("heading", { name: "Where is the red light?" })).toBeVisible();
  await expect.poll(desktop.painted).toEqual([[0, 3, 0xff0000]]);
  await page.screenshot({ path: testInfo.outputPath("guide-start.png") });
  await guide.getByRole("button", { name: "Bottom left", exact: true }).click();
  await expect(guide.getByRole("heading", { name: /blue light move/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("guide-direction.png") });
  await guide.getByRole("button", { name: "Up", exact: true }).click();

  for (const [corner, led] of [
    ["top left", 18],
    ["top right", 50],
    ["bottom right", 68],
  ] as const) {
    await expect(guide.getByRole("heading", { name: new RegExp(corner) })).toBeVisible();
    await guide.getByRole("slider", { name: "LED", exact: true }).fill(String(led));
    await expect.poll(desktop.painted).toEqual([[led - 1, 1, 0xffffff]]);
    if (corner === "top right")
      await page.screenshot({ path: testInfo.outputPath("guide-corner.png") });
    await guide.getByRole("button", { name: "Next", exact: true }).click();
  }
  await expect(guide.getByRole("heading", { name: /colors match/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("guide-check.png") });
  await guide.getByRole("button", { name: "Done", exact: true }).click();

  await expect(page.getByRole("button", { name: /Living room TV 100 LEDs/ })).toBeVisible();
  const [saved] = (await desktop.settings()).controllers;
  expect(
    saved!.segments.map(({ start, count, area }) => [start, count, "side" in area && area.side]),
  ).toEqual([
    [0, 18, "left"],
    [18, 32, "top"],
    [50, 18, "right"],
    [68, 32, "bottom"],
  ]);
  await page.screenshot({ path: testInfo.outputPath("strips.png") });
});

test("a wrong address is reported in place", async ({ page }) => {
  await recordLayoutShifts(page);
  const desktop = await desktopFixture(page);
  await desktop.openAmbientLight();
  await page.getByRole("button", { name: "Add strip", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add LED strip", exact: true });
  await expect(add.getByRole("button", { name: /Desk lamp/ })).toBeVisible();
  const button = add.getByRole("button", { name: "Add", exact: true });
  await add.getByLabel("IP address", { exact: true }).fill("192.168.1.99");
  await button.hover();
  const before = await button.boundingBox();
  await button.click();
  await expect(add.getByRole("alert")).not.toBeEmpty();
  expect(await button.boundingBox()).toEqual(before);
});

test("the strip editor saves each change and lights up the sides", async ({ page }, testInfo) => {
  const desktop = await desktopFixture(page, strip);
  await desktop.openAmbientLight();
  await page.getByRole("button", { name: /Living room TV 100 LEDs/ }).click();
  const editor = page.getByRole("dialog", { name: "Living room TV", exact: true });
  await expect.poll(async () => (await desktop.painted()).length).toBeGreaterThan(0);
  await editor.getByRole("button", { name: "Set up with the lights", exact: true }).hover();
  const framed = await editor.boundingBox();
  await page.screenshot({ path: testInfo.outputPath("editor-frame.png") });
  await editor.getByRole("radio", { name: "Panel", exact: true }).check({ force: true });
  await expect
    .poll(async () => (await desktop.settings()).controllers[0]!.segments[0]!.area.kind)
    .toBe("grid");
  await expect(editor.getByRole("radio", { name: "Panel", exact: true })).toBeChecked();
  expect(await editor.boundingBox()).toEqual(framed);
  await page.screenshot({ path: testInfo.outputPath("editor-panel.png") });
  await editor
    .getByRole("radio", { name: "Around the screen", exact: true })
    .check({ force: true });
  await expect
    .poll(async () => (await desktop.settings()).controllers[0]!.segments[0]!.area.kind)
    .toBe("edge");
});

test("the test screen plays patterns with live delay figures", async ({ page }, testInfo) => {
  await recordLayoutShifts(page);
  const desktop = await desktopFixture(page, strip);
  await desktop.openAmbientLight();
  await page.getByRole("button", { name: "Test", exact: true }).click();
  const screen = page.getByRole("dialog", { name: "Ambient light test", exact: true });
  await expect(screen.getByText("60/s").first()).toBeVisible();
  await expect(screen.getByText("88%", { exact: true })).toBeVisible();
  for (const pattern of ["Colors", "Sides", "Runner", "Flash", "White"]) {
    await screen.getByRole("radio", { name: pattern, exact: true }).check({ force: true });
    await page.screenshot({ path: testInfo.outputPath(`test-${pattern.toLowerCase()}.png`) });
  }
  await screen.getByRole("radio", { name: "Colors", exact: true }).check({ force: true });
  const delay = screen.locator(".test-delay strong");
  const before = Number.parseFloat(await delay.innerText());
  await screen.getByRole("button", { name: "More: Hold back lights", exact: true }).click();
  await expect
    .poll(async () => Number.parseFloat(await delay.innerText()) - before)
    .toBeCloseTo(10, 0);
  const card = (await screen.locator(".test-card").boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.abs(card.x + card.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(card.y + card.height / 2 - viewport.height / 2)).toBeLessThanOrEqual(1);
  expect(await layoutShifts(page)).toEqual([]);
  await screen.getByRole("button", { name: "Close", exact: true }).click();
  await expect(screen).toHaveCount(0);
});

test("the test keeps the lights on while they are held back", async ({ page }) => {
  const desktop = await desktopFixture(page, { ...strip, enabled: false });
  await desktop.openAmbientLight();
  await page.getByRole("button", { name: "Test", exact: true }).click();
  const screen = page.getByRole("dialog", { name: "Ambient light test", exact: true });
  await expect.poll(desktop.settings).toMatchObject({ enabled: true, delayMs: 0 });
  await screen.getByRole("button", { name: "More: Hold back lights", exact: true }).click();
  await expect.poll(desktop.settings).toMatchObject({ enabled: true, delayMs: 10 });
  await screen.getByRole("button", { name: "Close", exact: true }).click();
  await expect.poll(desktop.settings).toMatchObject({ enabled: false, delayMs: 10 });
});
