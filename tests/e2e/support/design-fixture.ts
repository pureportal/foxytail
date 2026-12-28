import type { Page } from "@playwright/test";
import { layoutFixture } from "./layout-fixture";

export async function designFixture(
  page: Page,
  options: { adult?: boolean; artwork?: boolean } = {},
) {
  const unhandled = await layoutFixture(page, options);
  const art = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const draw = (width: number, height: number, hue: number) => {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d")!;
      const sky = context.createLinearGradient(0, 0, width, height);
      sky.addColorStop(0, `hsl(${hue} 42% 47%)`);
      sky.addColorStop(1, `hsl(${hue + 30} 50% 10%)`);
      context.fillStyle = sky;
      context.fillRect(0, 0, width, height);
      context.fillStyle = "#efd5a0";
      context.beginPath();
      context.arc(width * 0.68, height * 0.28, width * 0.13, 0, Math.PI * 2);
      context.fill();
      for (let layer = 0; layer < 4; layer++) {
        context.fillStyle = `hsl(${hue + layer * 8} 35% ${24 - layer * 4}%)`;
        context.beginPath();
        context.moveTo(0, height * (0.45 + layer * 0.12));
        context.lineTo(width * 0.3, height * (0.28 + layer * 0.14));
        context.lineTo(width * 0.65, height * (0.58 + layer * 0.07));
        context.lineTo(width, height * (0.42 + layer * 0.14));
        context.lineTo(width, height);
        context.lineTo(0, height);
        context.fill();
      }
      return canvas.toDataURL("image/jpeg", 0.85);
    };
    return {
      posters: [205, 20, 145, 275, 335, 180].map((hue) => draw(512, 768, hue)),
      backdrop: draw(780, 440, 205),
    };
  });
  const titles = [
    "The Long Journey Home",
    "Nightfall",
    "Northern Lights",
    "The Last Horizon",
    "Quiet Hours",
    "Beyond the Pines",
  ];
  const movies = titles.map((title, index) => ({
    id: `design-${index}`,
    title,
    libraryId: "films",
    year: 2025 - index,
    artwork: {
      id: `design-${index}`,
      kind: "movie",
      fingerprint: "a".repeat(64),
      backdropFingerprint: "b".repeat(64),
    },
    externalIds: {},
    availableCount: 1,
    editionCount: 1,
    versionCount: 1,
    protected: false,
    watched: false,
    genres: index % 2 ? ["Drama"] : ["Adventure", "Drama"],
  }));
  const series = {
    ...movies[2],
    id: "design-series",
    artwork: { ...movies[2]!.artwork, id: "design-series", kind: "series" },
    episodeCount: 8,
    watchedCount: 2,
    availableCount: 8,
    kind: "series",
  };
  const release = {
    id: "design-album",
    title: "Quiet Hours",
    year: 2025,
    edition: null,
    artwork: { ...movies[4]!.artwork, id: "design-album", kind: "release" },
    libraryId: "music",
    externalIds: {},
    artists: [],
    trackCount: 0,
    discCount: 1,
    genres: [],
    groupId: "design-album-group",
  };
  const empty = { items: [], nextCursor: null };
  const overview =
    "A journey through remote mountains brings two strangers together as the seasons change around them.";
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/v1", "");
    if (path.startsWith("/artwork/")) {
      const backdrop = url.searchParams.get("variant") === "backdrop";
      const index = Number(path.split("-").at(-1));
      const image = backdrop ? art.backdrop : art.posters[Number.isInteger(index) ? index : 2]!;
      await route.fulfill({
        contentType: "image/jpeg",
        body: Buffer.from(image.slice(image.indexOf(",") + 1), "base64"),
      });
    } else if (path === "/movies")
      await route.fulfill({
        json: {
          items: movies.filter((movie) =>
            movie.title.toLowerCase().includes((url.searchParams.get("query") ?? "").toLowerCase()),
          ),
          nextCursor: null,
        },
      });
    else if (path === "/movies/facets")
      await route.fulfill({
        json: {
          genres: ["Adventure", "Drama"],
          tags: [],
          resolutions: [],
          years: movies.map((movie) => movie.year),
          categories: [],
          unavailable: false,
        },
      });
    else if (path === "/series/facets")
      await route.fulfill({
        json: {
          genres: ["Drama"],
          tags: [],
          resolutions: [],
          kinds: ["series"],
          categories: [],
          unavailable: false,
        },
      });
    else if (/^\/movies\/design-\d+$/.test(path)) {
      const movie = movies.find((movie) => path.endsWith(movie.id))!;
      await route.fulfill({
        json: {
          movie,
          metadata: { overview, genres: ["Adventure", "Drama"] },
          editions: [{ id: "edition", name: "Theatrical", availableCount: 1, resume: null }],
          selectedEditionId: "edition",
          extraCount: 0,
        },
      });
    } else if (/^\/movies\/design-\d+\/languages$/.test(path)) await route.fulfill({ json: {} });
    else if (/^\/movies\/design-\d+\/metadata-links$/.test(path))
      await route.fulfill({ json: { manual: false } });
    else if (path.match(/^\/movies\/design-\d+\/versions$/))
      await route.fulfill({
        json:
          url.searchParams.get("extras") === "true"
            ? empty
            : {
                items: [
                  {
                    fileId: `${path.split("/")[2]}-file`,
                    fingerprint: "f".repeat(64),
                    editionId: "edition",
                    item: {
                      id: "one",
                      libraryId: "films",
                      title: "The Long Journey Home",
                      kind: "movie",
                      metadata: { year: 2025, genres: ["Adventure"] },
                      protected: false,
                    },
                    available: true,
                    filename: "The Long Journey Home (2025).mkv",
                    container: "matroska",
                    size: 4_000_000_000,
                    duration: 7200,
                    bitrate: 4_000_000,
                    resolution: 1080,
                    tracks: [],
                    chapters: [],
                    segments: [],
                  },
                ],
                nextCursor: null,
              },
      });
    else if (path === "/series")
      await route.fulfill({
        json: {
          items: [series].filter((item) =>
            item.title.toLowerCase().includes((url.searchParams.get("query") ?? "").toLowerCase()),
          ),
          nextCursor: null,
        },
      });
    else if (path === "/series/design-series")
      await route.fulfill({
        json: {
          series,
          metadata: { overview },
          seasons: [],
          selectedOrder: { basis: "aired", orderId: null },
        },
      });
    else if (path === "/series/design-series/orders") await route.fulfill({ json: empty });
    else if (path === "/series/design-series/languages") await route.fulfill({ json: {} });
    else if (path.startsWith("/series/design-series/episodes"))
      await route.fulfill({ json: empty });
    else if (path === "/albums")
      await route.fulfill({ json: { items: [release], nextCursor: null } });
    else if (path === "/albums/design-album") await route.fulfill({ json: { release, discs: [] } });
    else if (path === "/albums/design-album/tracks") await route.fulfill({ json: empty });
    else await route.fallback();
  });
  return unhandled;
}
