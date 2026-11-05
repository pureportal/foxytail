import { before, after, test } from "node:test";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, expect } from "@playwright/test";

const web = fileURLToPath(new URL("../apps/web/", import.meta.url));
const require = createRequire(new URL("../apps/web/package.json", import.meta.url));
const { build, normalizePath } = await import(pathToFileURL(require.resolve("vite")).href);
const { default: react } = await import(
  pathToFileURL(require.resolve("@vitejs/plugin-react")).href
);
const options = {
  title: "A–Z",
  added: "Recently added",
  year_desc: "Year: newest",
  year_asc: "Year: oldest",
  runtime_asc: "Playtime: shortest",
  runtime_desc: "Playtime: longest",
  rating_tmdb: "TMDB rating",
  rating_imdb: "IMDb rating",
  rating_rotten_tomatoes: "Rotten Tomatoes",
  rating_metacritic: "Metacritic",
};
let browser;
let javascript;
let stylesheet;

before(async () => {
  const result = await build({
    root: web,
    configFile: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      react(),
      {
        name: "order-menu-test",
        resolveId(id) {
          if (id.endsWith("virtual:order-menu-test")) return "\0order-menu-test";
        },
        load(id) {
          if (id !== "\0order-menu-test") return;
          return `
          import React from ${JSON.stringify(normalizePath(require.resolve("react")))};
          import { createRoot } from ${JSON.stringify(normalizePath(require.resolve("react-dom/client")))};
          import { OrderMenu } from ${JSON.stringify(normalizePath(fileURLToPath(new URL("../apps/web/src/OrderMenu.tsx", import.meta.url))))};
          function Test() {
            const [value, setValue] = React.useState("title");
            return React.createElement(React.Fragment, null,
              React.createElement("button", {id: "before"}, "Before menu"),
              React.createElement(OrderMenu, {value, options: ${JSON.stringify(options)}, onChange: setValue}),
              React.createElement("button", {id: "after"}, "After menu"),
              React.createElement("output", null, value));
          }
          createRoot(document.getElementById("root")).render(React.createElement(Test));
        `;
        },
      },
    ],
    build: {
      write: false,
      minify: false,
      lib: { entry: "virtual:order-menu-test", formats: ["iife"], name: "OrderMenuTest" },
    },
  });
  const output = (Array.isArray(result) ? result : [result]).flatMap((build) => build.output);
  javascript = output.find((entry) => entry.type === "chunk").code;
  stylesheet = output
    .filter((entry) => entry.type === "asset" && entry.fileName.endsWith(".css"))
    .map((entry) => entry.source)
    .join("\n");
  browser = await chromium.launch({ channel: "msedge" });
});

after(async () => {
  await browser?.close();
});

async function pageFor(context, width = 960, height = 800) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  context.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], "The menu should render without browser errors");
  });
  await page.setContent(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Order menu test</title><style>
    :root { --surface:#202124; --text:#f3f4f5; --muted:#a5a6ab; --field:#28292d;
      --field-hover:#34353b; --hairline-strong:#48494f; --pill:999px;
      --accent-border:#aa8059; --accent-tint:#58442f; --color-accent:#efb97e; }
    * { box-sizing:border-box; } body { background:#101113; color:var(--text); font-family:Arial; padding:16px; }
    #root { display:grid; gap:12px; max-width:280px; margin-left:auto; }
    .app-icon { width:1rem; height:1rem; } button { cursor:pointer; font-family:inherit; }
    ${stylesheet}
    </style></head><body><main id="root"></main></body></html>`);
  await page.addScriptTag({ content: javascript });
  await expect(page.getByRole("button", { name: /^Order by:/ })).toBeVisible();
  return page;
}

test("order menu selects and restores focus with Enter, Space, Escape and Tab", async (context) => {
  const page = await pageFor(context);
  const trigger = page.getByRole("button", { name: /^Order by:/ });
  const menu = page.getByRole("menu", { name: "Order by", exact: true });
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitemradio", { checked: true })).toBeFocused();
  await menu.getByRole("menuitemradio", { name: "Playtime: shortest", exact: true }).click();
  await expect(page.locator("output")).toHaveText("runtime_asc");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName("Order by: Playtime: shortest");
  await trigger.press("ArrowDown");
  await expect(
    menu.getByRole("menuitemradio", { name: "Playtime: shortest", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("i");
  await expect(menu.getByRole("menuitemradio", { name: "IMDb rating", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("output")).toHaveText("rating_imdb");
  await expect(trigger).toBeFocused();
  await trigger.press("Space");
  await expect(menu.getByRole("menuitemradio", { checked: true })).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.press("Space");
  await expect(page.locator("output")).toHaveText("title");
  await trigger.press("Enter");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toHaveCount(0);
  await trigger.click();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "After menu" })).toBeFocused();
  await expect(menu).toHaveCount(0);
  await trigger.click();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("button", { name: "Before menu" })).toBeFocused();
  await expect(menu).toHaveCount(0);
});

test("keyboard navigation wraps and typeahead cycles or completes a label", async (context) => {
  const page = await pageFor(context);
  const trigger = page.getByRole("button", { name: /^Order by:/ });
  const menu = page.getByRole("menu");
  const first = menu.getByRole("menuitemradio").first();
  const last = menu.getByRole("menuitemradio").last();
  await trigger.press("ArrowUp");
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(last).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(first).toBeFocused();
  await page.keyboard.press("End");
  await expect(last).toBeFocused();
  await page.keyboard.press("Home");
  await expect(first).toBeFocused();
  await page.keyboard.press("p");
  await expect(
    menu.getByRole("menuitemradio", { name: "Playtime: shortest", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("p");
  await expect(
    menu.getByRole("menuitemradio", { name: "Playtime: longest", exact: true }),
  ).toBeFocused();
  await page.keyboard.type("laytime");
  await expect(
    menu.getByRole("menuitemradio", { name: "Playtime: longest", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.type("ro");
  await expect(
    menu.getByRole("menuitemradio", { name: "Rotten Tomatoes", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await trigger.click();
  await page.keyboard.press("i");
  await expect(menu.getByRole("menuitemradio", { name: "IMDb rating", exact: true })).toBeFocused();
  await expect(page.locator("output")).toHaveText("title");
});

test("all ten choices select independently and outside interaction dismisses the menu", async (context) => {
  const page = await pageFor(context);
  const trigger = page.getByRole("button", { name: /^Order by:/ });
  const menu = page.getByRole("menu");
  for (const [value, label] of Object.entries(options)) {
    await trigger.click();
    await menu.getByRole("menuitemradio", { name: label, exact: true }).click();
    await expect(page.locator("output")).toHaveText(value);
    await expect(trigger).toBeFocused();
    await expect(menu).toHaveCount(0);
  }
  await trigger.click();
  await page.mouse.click(4, 4);
  await expect(menu).toHaveCount(0);
  await trigger.click();
  await page.getByRole("button", { name: "After menu" }).focus();
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("button", { name: "After menu" })).toBeFocused();
  await trigger.click();
  await trigger.click();
  await expect(menu).toHaveCount(0);
});

test("all ordering choices stay reachable without mobile overflow", async (context) => {
  const page = await pageFor(context, 320, 440);
  const trigger = page.getByRole("button", { name: /^Order by:/ });
  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox();
  assert.ok(box.x >= 8 && box.x + box.width <= 312);
  assert.ok(box.y >= 8 && box.y + box.height <= 432);
  await expect(menu.getByRole("menuitemradio")).toHaveCount(10);
  assert.ok(await menu.evaluate((element) => element.scrollHeight > element.clientHeight));
  assert.ok(await menu.evaluate((element) => element.scrollWidth <= element.clientWidth));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (process.env.ORDER_MENU_SCREENSHOTS === "1") {
    await mkdir("artifacts/ratings-check", { recursive: true });
    await page.screenshot({ path: "artifacts/ratings-check/order-menu-mobile.png" });
  }
  const last = menu.getByRole("menuitemradio", { name: "Metacritic", exact: true });
  await page.keyboard.press("End");
  await expect(last).toBeFocused();
  const lastBox = await last.boundingBox();
  assert.ok(lastBox.y >= box.y && lastBox.y + lastBox.height <= box.y + box.height);
  await last.click();
  await expect(page.locator("output")).toHaveText("rating_metacritic");
  await trigger.click();
  await expect(last).toBeFocused();
  await expect(menu).toBeVisible();
  await page.keyboard.press("Home");
  await expect(menu.getByRole("menuitemradio").first()).toBeFocused();
  await page.mouse.click(4, 4);
  await expect(menu).toHaveCount(0);
});

test("an upward opening menu stays above its trigger in a short viewport", async (context) => {
  const page = await pageFor(context, 320, 360);
  await page.locator("#root").evaluate((element) => {
    Object.assign(element.style, {
      position: "fixed",
      right: "24px",
      bottom: "16px",
      width: "272px",
    });
  });
  const trigger = page.getByRole("button", { name: /^Order by:/ });
  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox();
  const anchor = await trigger.boundingBox();
  assert.ok(box.y >= 8);
  assert.ok(box.y + box.height <= anchor.y - 8);
  assert.ok(box.x >= 8 && box.x + box.width <= 312);
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitemradio").last()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("output")).toHaveText("rating_metacritic");
  await expect(trigger).toBeFocused();
});

test("viewport changes and page scrolling dismiss without losing keyboard focus", async (context) => {
  const page = await pageFor(context);
  const trigger = page.getByRole("button", { name: /^Order by:/ });
  const menu = page.getByRole("menu");
  await trigger.click();
  await page.setViewportSize({ width: 800, height: 600 });
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.evaluate(() => {
    document.body.style.minHeight = "200vh";
  });
  await trigger.click();
  await page.evaluate(() => window.scrollTo(0, 40));
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("open menu uses the theme with visible selection and keyboard focus", async (context) => {
  const page = await pageFor(context);
  const trigger = page.getByRole("button", { name: /^Order by:/ });
  await trigger.press("ArrowDown");
  const menu = page.getByRole("menu");
  const selected = menu.getByRole("menuitemradio", { checked: true });
  await expect(selected).toBeFocused();
  await expect(menu).toHaveCSS("background-color", "rgb(32, 33, 36)");
  await expect(selected).toHaveCSS("background-color", "rgb(88, 68, 47)");
  await expect(selected).toHaveCSS("box-shadow", "rgb(239, 185, 126) 0px 0px 0px 2px inset");
  if (process.env.ORDER_MENU_SCREENSHOTS === "1") {
    await mkdir("artifacts/ratings-check", { recursive: true });
    await page.screenshot({ path: "artifacts/ratings-check/order-menu-desktop.png" });
  }
});
