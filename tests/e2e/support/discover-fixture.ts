import type { Page } from "@playwright/test";
import { layoutFixture } from "./layout-fixture";

const integrationId = "2a7d0c4e-5b1f-4e3a-9c8d-7e6f5a4b3c21";

const titles: Record<string, readonly (readonly [string, string, number])[]> = {
  movie: [
    ["The Long Journey Home", "", 2026],
    ["Nightfall Protocol", "", 2025],
    ["Northern Lights", "", 2026],
    ["The Last Horizon", "", 2024],
    ["Quiet Hours", "", 2026],
    ["Beyond the Pines", "", 2023],
    ["Glass Harbor", "", 2026],
    ["A Film with a Much Longer Title Than Usual", "", 2025],
    ["Ember", "", 2022],
    ["Saltwater", "", 2026],
  ],
  books: [
    ["Atomic Habits", "James Clear", 2016],
    ["The Psychology of Money", "Morgan Housel", 2020],
    ["Dune", "Frank Herbert", 1965],
    ["Project Hail Mary", "Andy Weir", 2021],
    ["The Hobbit", "J. R. R. Tolkien", 1937],
    ["Circe", "Madeline Miller", 2018],
    ["Piranesi", "Susanna Clarke", 2020],
    ["Educated", "Tara Westover", 2018],
    ["The Midnight Library", "Matt Haig", 2020],
    ["Tomorrow, and Tomorrow, and Tomorrow", "Gabrielle Zevin", 2022],
  ],
  manga: [
    ["One Piece", "Eiichiro Oda", 1997],
    ["Blue Lock", "Muneyuki Kaneshiro", 2018],
    ["Dandadan", "Yukinobu Tatsu", 2021],
    ["Chainsaw Man", "Tatsuki Fujimoto", 2018],
    ["Frieren: Beyond Journey's End", "Kanehito Yamada", 2020],
    ["Kaiju No. 8", "Naoya Matsumoto", 2020],
    ["Sakamoto Days", "Yuto Suzuki", 2020],
    ["The Summer Hikaru Died", "Mokumokuren", 2021],
  ],
  music: [
    ["ARIRANG", "BTS", 2026],
    ["BRAT", "Charli xcx", 2024],
    ["GNX", "Kendrick Lamar", 2024],
    ["Short n' Sweet", "Sabrina Carpenter", 2024],
    ["Hit Me Hard and Soft", "Billie Eilish", 2024],
    ["Tension", "Kylie Minogue", 2023],
    ["Romance", "Fontaines D.C.", 2024],
    ["OK Computer", "Radiohead", 1997],
    ["Blonde", "Frank Ocean", 2016],
  ],
};

export async function discoverFixture(page: Page) {
  const unhandled = await layoutFixture(page);
  const browsed: URLSearchParams[] = [];
  const art = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const draw = (width: number, height: number, hue: number) => {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d")!;
      const sky = context.createLinearGradient(0, 0, width, height);
      sky.addColorStop(0, `hsl(${hue} 48% 52%)`);
      sky.addColorStop(1, `hsl(${hue + 35} 55% 14%)`);
      context.fillStyle = sky;
      context.fillRect(0, 0, width, height);
      context.fillStyle = `hsl(${hue + 160} 60% 72% / 0.75)`;
      context.beginPath();
      context.arc(width * 0.62, height * 0.36, Math.min(width, height) * 0.2, 0, Math.PI * 2);
      context.fill();
      for (let layer = 0; layer < 3; layer++) {
        context.fillStyle = `hsl(${hue + layer * 10} 35% ${22 - layer * 5}%)`;
        context.beginPath();
        context.moveTo(0, height * (0.55 + layer * 0.12));
        context.lineTo(width * 0.35, height * (0.42 + layer * 0.12));
        context.lineTo(width * 0.7, height * (0.62 + layer * 0.08));
        context.lineTo(width, height * (0.5 + layer * 0.12));
        context.lineTo(width, height);
        context.lineTo(0, height);
        context.fill();
      }
      return canvas.toDataURL("image/jpeg", 0.82);
    };
    const hues = [12, 48, 96, 150, 196, 232, 276, 318, 340, 170];
    return {
      poster: hues.map((hue) => draw(342, 513, hue)),
      square: hues.map((hue) => draw(500, 500, hue)),
      backdrop: hues.map((hue) => draw(1280, 720, hue)),
      banner: hues.map((hue) => draw(1280, 360, hue)),
    };
  });
  await page.route("**/api/v1/discover/images/**", (route) => {
    const file = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1)!);
    const index = Number(file.match(/(\d+)\.jpg$/)?.[1] ?? 0) % 10;
    const set = file.startsWith("anilist-banner-")
      ? art.banner
      : file.startsWith("backdrop-")
        ? art.backdrop
        : file.startsWith("caa-")
          ? art.square
          : art.poster;
    return route.fulfill({ json: { data_url: set[index] } });
  });
  await page.route("**/api/v1/genres?**", (route) =>
    route.fulfill({
      json: {
        items: [
          { id: "18", name: "Drama" },
          { id: "35", name: "Comedy" },
        ],
        nextCursor: null,
      },
    }),
  );
  await page.route("**/api/v1/title-details?**", (route) =>
    route.fulfill({
      json: {
        overview:
          "A sweeping story of ambition and survival that follows two strangers across a changing world.",
        tagline: null,
        runtime: 118,
        pages: null,
        volumes: null,
        status: "Released",
        genres: ["Drama", "Adventure"],
        seasons: [],
      },
    }),
  );
  await page.route("**/api/v1/featured-titles?**", (route) => {
    const search = new URL(route.request().url()).searchParams;
    browsed.push(search);
    const kind = search.get("kind") ?? "movie";
    const category = search.get("category") ?? "book";
    const set =
      kind === "music"
        ? "music"
        : kind === "books"
          ? category === "manga"
            ? "manga"
            : "books"
          : "movie";
    const offset = ["trending", "popular", "new", "upcoming", "top_rated"].indexOf(
      search.get("list") ?? "trending",
    );
    const items = titles[set]!.map(([title, creator, year], index) => {
      const art = (index + Math.max(offset, 0)) % 10;
      return {
        id:
          set === "music"
            ? `${String(index).padStart(8, "0")}-0000-4000-8000-000000000000`
            : set === "books"
              ? `OL${index + 1}W`
              : String(1000 + index),
        entity:
          set === "music"
            ? "release-group"
            : set === "manga"
              ? "manga"
              : set === "books"
                ? "work"
                : kind === "movie" || kind === "adult"
                  ? "movie"
                  : "tv",
        kind: set === "books" ? category : set === "movie" ? kind : set,
        title,
        originalTitle: null,
        creators: creator ? [creator] : [],
        format: set === "music" ? (index % 4 === 3 ? "EP" : "Album") : null,
        year,
        releaseDate: `${year}-05-01`,
        overview:
          set === "music"
            ? null
            : "A relentless journey that follows unlikely allies as they chase an impossible dream.",
        rating: set === "music" ? null : 6.4 + ((index * 7) % 30) / 10,
        votes: 120,
        poster:
          set === "music"
            ? `caa-${art}.jpg`
            : set === "manga"
              ? `anilist-bx${art}.jpg`
              : set === "books"
                ? index === 7
                  ? null
                  : `openlibrary-${art}.jpg`
                : `poster-${art}.jpg`,
        backdrop:
          set === "movie"
            ? `backdrop-${art}.jpg`
            : set === "manga"
              ? `anilist-banner-${art}.jpg`
              : null,
        genres: [],
        originalLanguage: "en",
        inLibrary: index === 2,
        request: index === 4 ? { id: "request", status: "monitoring" } : null,
      };
    });
    return route.fulfill({
      json: {
        integrationId,
        items,
        nextCursor:
          search.get("cursor") === "3" ? null : String(Number(search.get("cursor") ?? 1) + 1),
      },
    });
  });
  return { unhandled, browsed };
}
