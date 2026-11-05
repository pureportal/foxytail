import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, expect } from "@playwright/test";

const require = createRequire(new URL("../apps/web/package.json", import.meta.url));
const { build, normalizePath } = await import(pathToFileURL(require.resolve("vite")).href);
const { default: react } = await import(
  pathToFileURL(require.resolve("@vitejs/plugin-react")).href
);

test("automatic movie matches can be corrected and returned to automatic matching", async () => {
  const result = await build({
    root: fileURLToPath(new URL("../apps/web/", import.meta.url)),
    configFile: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      react(),
      {
        name: "metadata-links-test",
        resolveId(id) {
          if (id.endsWith("virtual:metadata-links-test")) return "\0metadata-links-test";
        },
        load(id) {
          if (id !== "\0metadata-links-test") return;
          return `
          import React from ${JSON.stringify(normalizePath(require.resolve("react")))};
          import { createRoot } from ${JSON.stringify(normalizePath(require.resolve("react-dom/client")))};
          import { MovieMetadataLinks } from ${JSON.stringify(normalizePath(fileURLToPath(new URL("../apps/web/src/MovieMetadataLinks.tsx", import.meta.url))))};
          let links = {tmdb_id:"11",imdb_id:"tt0076759",manual:false};
          window.calls = [];
          const api = {request: async (path, method = "GET", body) => {
            window.calls.push({path,method,body});
            if (method === "PUT") links = {...body,manual:true};
            if (method === "DELETE") links = {tmdb_id:null,imdb_id:null,manual:false};
            return links;
          }};
          createRoot(document.getElementById("root")).render(React.createElement(MovieMetadataLinks,{
            api,id:"movie-id",run:async work=>work(),onRefresh:async()=>{}
          }));
        `;
        },
      },
    ],
    build: {
      write: false,
      minify: false,
      lib: { entry: "virtual:metadata-links-test", formats: ["iife"], name: "MetadataLinksTest" },
    },
  });
  const output = (Array.isArray(result) ? result : [result]).flatMap((result) => result.output);
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setContent(
      '<!doctype html><html lang="en"><head><title>Metadata links</title></head><body><main id="root"></main></body></html>',
    );
    await page.addScriptTag({ content: output.find((entry) => entry.type === "chunk").code });
    await expect(page.getByText("Automatic matching", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Use automatic matching" })).toHaveCount(0);
    await page.getByLabel("TMDB ID", { exact: true }).fill("42");
    await page.getByLabel("IMDb ID", { exact: true }).fill("");
    await page.getByRole("button", { name: "Save links", exact: true }).click();
    await expect(page.getByRole("button", { name: "Use automatic matching" })).toBeVisible();
    assert.deepEqual(
      await page.evaluate(() => window.calls.find((call) => call.method === "PUT").body),
      { tmdb_id: "42", imdb_id: null },
    );
    await expect(page.getByRole("link", { name: "TMDB", exact: true })).toHaveAttribute(
      "href",
      "https://www.themoviedb.org/movie/42",
    );
    await page.getByRole("button", { name: "Use automatic matching" }).click();
    await expect(page.getByText("Automatic matching", { exact: true })).toBeVisible();
    await expect(page.getByLabel("TMDB ID", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("IMDb ID", { exact: true })).toHaveValue("");
    assert.equal(
      await page.evaluate(() => window.calls.filter((call) => call.method === "DELETE").length),
      1,
    );
    await page.getByRole("button", { name: "Save links", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Enter a TMDB or IMDb ID.");
    assert.equal(
      await page.evaluate(() => window.calls.filter((call) => call.method === "PUT").length),
      1,
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
