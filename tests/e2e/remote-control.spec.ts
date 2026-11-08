import { test, expect, type Page } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import { layoutFixture } from "./support/layout-fixture";

test.use({ viewport: { width: 1280, height: 800 } });

const card = (page: Page, title: string) =>
  page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .locator(".catalog-card-play");

const navigation = (page: Page) => page.getByRole("navigation", { name: "Main", exact: true });

async function openLibrary(page: Page) {
  const unhandled = await layoutFixture(page);
  await page.goto("/");
  await expect(card(page, "Nightfall")).toBeVisible();
  return unhandled;
}

async function connectGamepad(page: Page) {
  await page.evaluate(() => {
    const gamepad = {
      index: 0,
      id: "Test controller",
      mapping: "standard",
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [gamepad] });
    Object.assign(window, { testGamepad: gamepad });
    window.dispatchEvent(new Event("gamepadconnected"));
  });
  return async (button: number, hold = 80) => {
    const press = (pressed: boolean) =>
      page.evaluate(
        ([index, pressed]) => {
          const gamepad = (window as unknown as { testGamepad: { buttons: unknown[] } })
            .testGamepad;
          gamepad.buttons[index as number] = { pressed, value: pressed ? 1 : 0 };
        },
        [button, pressed] as const,
      );
    await press(true);
    await page.waitForTimeout(hold);
    await press(false);
    await page.waitForTimeout(120);
  };
}

const remoteKey = (page: Page, init: { key: string; keyCode?: number }) =>
  page.evaluate(
    (init) =>
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
      ),
    init,
  );

test("arrow keys move focus across navigation and cards and remember the last card", async ({
  page,
}) => {
  const unhandled = await openLibrary(page);
  await page.keyboard.press("ArrowDown");
  await expect(
    navigation(page).getByRole("button", { name: "Library", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByLabel("Search", { exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(card(page, "The Long Journey Home")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(card(page, "Nightfall")).toBeFocused();
  const missing = card(page, "A Film with a Longer Title That Wraps Across Several Lines");
  await page.keyboard.press("ArrowRight");
  await expect(missing).toBeFocused();
  await expect(missing).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("ArrowRight");
  await expect(card(page, "Quiet Hours")).toBeFocused();
  for (const title of [
    "A Film with a Longer Title That Wraps Across Several Lines",
    "Nightfall",
    "The Long Journey Home",
  ]) {
    await page.keyboard.press("ArrowLeft");
    await expect(card(page, title)).toBeFocused();
  }
  await page.keyboard.press("ArrowLeft");
  await expect(
    navigation(page).getByRole("button", { name: "Library", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(card(page, "The Long Journey Home")).toBeFocused();
  await expect(card(page, "The Long Journey Home")).toHaveCSS("outline-style", "solid");
  expect(unhandled).toEqual([]);
});

test("holding OK opens the card actions and the Back key closes them", async ({ page }) => {
  const unhandled = await openLibrary(page);
  const nightfall = card(page, "Nightfall");
  await nightfall.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Nightfall actions" });
  const rightClick = await menu.getByRole("menuitem").allInnerTexts();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await nightfall.focus();
  await page.keyboard.down("Enter");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.up("Enter");
  await expect(menu.getByRole("menuitem")).toHaveText(rightClick);
  await page.keyboard.press("ArrowRight");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await remoteKey(page, { key: "Unidentified", keyCode: 461 });
  await expect(menu).toHaveCount(0);
  await expect(nightfall).toBeFocused();
  expect(unhandled).toEqual([]);
});

test("a mouse long press opens the card actions instead of playing", async ({ page }) => {
  const unhandled = await openLibrary(page);
  const box = (await card(page, "Nightfall").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await page.mouse.down();
  const menu = page.getByRole("menu", { name: "Nightfall actions" });
  await expect(menu).toBeVisible();
  await page.mouse.up();
  await expect(menu).toBeVisible();
  await expect(page.getByRole("main", { name: "Video player" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Add to favorites" }).click();
  await expect(
    page.getByRole("button", { name: "Remove Nightfall from favorites", exact: true }),
  ).toBeVisible();
  expect(unhandled).toEqual([]);
});

test("a gamepad navigates, opens actions, searches and goes back", async ({ page }) => {
  const unhandled = await openLibrary(page);
  const press = await connectGamepad(page);
  const [confirm, back, menu, search, start, , down, , right] = [0, 1, 2, 3, 9, 12, 13, 14, 15];
  await press(down);
  await expect(
    navigation(page).getByRole("button", { name: "Library", exact: true }),
  ).toBeFocused();
  await press(right);
  await press(down);
  await press(right);
  await expect(card(page, "Nightfall")).toBeFocused();
  await press(menu);
  const actions = page.getByRole("menu", { name: "Nightfall actions" });
  await expect(actions).toBeVisible();
  await press(back);
  await expect(actions).toHaveCount(0);
  await expect(card(page, "Nightfall")).toBeFocused();
  await press(confirm, 800);
  await expect(actions).toBeVisible();
  await press(back);
  await expect(card(page, "Nightfall")).toBeFocused();
  await press(search);
  await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible();
  await press(back);
  await expect(page.getByRole("dialog", { name: "Search" })).toHaveCount(0);
  await expect(card(page, "Nightfall")).toBeFocused();
  await press(start);
  await expect(
    navigation(page).getByRole("button", { name: "Library", exact: true }),
  ).toBeFocused();
  expect(unhandled).toEqual([]);
});

test.describe("television browser", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  });

  test("Up and Down leave a dropdown without changing it", async ({ page }) => {
    const unhandled = await openLibrary(page);
    const view = page.getByRole("combobox", { name: "View", exact: true });
    await view.focus();
    const value = await view.inputValue();
    await page.keyboard.press("ArrowDown");
    await expect(view).toHaveValue(value);
    await expect(view).not.toBeFocused();
    await expect(page.locator(".catalog-card-play:focus")).toHaveCount(1);
    expect(unhandled).toEqual([]);
  });
});
