import { randomBytes, randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import type { Scope } from "@pureportal/catalog";
import { createMediaLibrary, type LibraryRoots } from "./media.ts";
import { type FoxytailServer, query, recreateDatabase } from "./server.ts";

export const WEBHOOK_URL = "https://example.com/hooks/foxytail";
export const SCOPE_SETS: Scope[][] = [
  ["mcp:read"],
  ["mcp:read", "mcp:write"],
  ["mcp:read", "mcp:write", "mcp:execute"],
];

export const REQUESTS = [
  {
    title: "The Silver Fjord",
    kind: "movie",
    status: "awaiting_approval",
    reason: null,
  },
  {
    title: "Lantern Street",
    kind: "series",
    status: "awaiting_approval",
    reason: null,
  },
  {
    title: "Echoes of Tamsin",
    kind: "movie",
    status: "needs_attention",
    reason: "download_failed",
  },
  { title: "Orchard Road", kind: "book", status: "monitoring", reason: null },
  { title: "Paper Comets", kind: "movie", status: "available", reason: null },
  {
    title: "Blue Hour Sessions",
    kind: "music",
    status: "rejected",
    reason: "We already own it on vinyl",
  },
] as const;

interface Page<T> {
  items: T[];
}

interface Titled {
  id: string;
  title: string;
}

class Browser {
  private readonly origin: string;
  private readonly cookie: string;
  private readonly csrf: string;

  constructor(origin: string, cookie: string, csrf: string) {
    this.origin = origin;
    this.cookie = cookie;
    this.csrf = csrf;
  }

  static async setUp(server: FoxytailServer): Promise<Browser> {
    const origin = server.origin;
    const setup = await fetch(`${origin}/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({
        token: await server.setupToken(),
        email: "robin@household.example.test",
        displayName: "Robin",
        password: randomBytes(24).toString("base64url"),
      }),
    });
    if (!setup.ok) throw new Error(`Owner setup returned ${setup.status}`);
    const cookie = setup.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const me = await fetch(`${origin}/api/v1/me`, { headers: { cookie } });
    if (!me.ok) throw new Error(`/api/v1/me returned ${me.status}`);
    const browser = new Browser(origin, cookie, ((await me.json()) as { csrf: string }).csrf);
    await browser.send("PUT", "/auth/settings", { registration: "closed" });
    return browser;
  }

  async send<T>(method: string, route: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.origin}${route}`, {
      method,
      headers: {
        cookie: this.cookie,
        origin: this.origin,
        "x-csrf-token": this.csrf,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${route} returned ${response.status}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  async find(route: string, title: string): Promise<string> {
    const page = await this.send<Page<Titled>>(
      "GET",
      `/api/v1/${route}?${new URLSearchParams({ query: title })}`,
    );
    const match = page.items.find((item) => item.title === title);
    if (!match) throw new Error(`${title} is not in /api/v1/${route}`);
    return match.id;
  }
}

async function scanned(database: string): Promise<boolean> {
  const [counts] = await query<Record<string, string>>(
    database,
    "SELECT (SELECT count(*) FROM movie_works) movies,(SELECT count(*) FROM tv_episode_items) episodes,(SELECT count(*) FROM music_tracks) tracks,(SELECT count(*) FROM book_entries) books,(SELECT count(*) FROM jobs WHERE state IN ('queued','running') AND available_at<=now()) jobs",
  );
  return (
    Number(counts!.movies) === 6 &&
    Number(counts!.episodes) === 6 &&
    Number(counts!.tracks) === 5 &&
    Number(counts!.books) >= 4 &&
    Number(counts!.jobs) === 0
  );
}

async function waitForScan(database: string): Promise<void> {
  for (let attempt = 0; attempt < 360; attempt += 1) {
    if (await scanned(database)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The library scan did not finish");
}

async function seedRequests(database: string): Promise<void> {
  const [owner] = await query<{ id: string }>(database, "SELECT id FROM profiles");
  for (const [index, request] of REQUESTS.entries()) {
    const id = randomUUID();
    const changed = new Date(Date.now() - (index + 1) * 3_600_000);
    await query(
      database,
      "INSERT INTO requests(id,profile_id,kind,title,status,reason,protected,scope,languages,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,false,$7,'{}',$8,$8)",
      [
        id,
        owner!.id,
        request.kind,
        request.title,
        request.status,
        request.reason,
        { type: "title" },
        changed,
      ],
    );
    await query(
      database,
      "INSERT INTO request_history(request_id,status,reason,created_at) VALUES($1,$2,$3,$4)",
      [id, request.status, request.reason, changed],
    );
    await query(database, "INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)", [
      id,
      owner!.id,
    ]);
  }
}

export async function seedHousehold(
  server: FoxytailServer,
  database: string,
  ffmpeg: string,
): Promise<Map<string, string>> {
  const library = path.join(server.data, "library");
  await rm(library, { recursive: true, force: true });
  const roots: LibraryRoots = await createMediaLibrary(library, ffmpeg);
  await recreateDatabase(database);
  await server.migrate(database);
  await server.start(database, ["serve", "worker"]);
  try {
    const browser = await Browser.setUp(server);
    const libraries = new Map<string, string>();
    for (const [name, folder] of Object.entries(roots)) {
      const created = await browser.send<{ id: string }>("POST", "/api/v1/libraries", {
        name,
        roots: [{ folder }],
      });
      libraries.set(name, created.id);
    }
    await waitForScan(database);
    await seedRequests(database);
    const watched = await browser.find("items", "Iron Meridian");
    await browser.send("PUT", `/api/v1/items/${watched}/watched`, { watched: true });
    for (const target of [
      { type: "movie", id: await browser.find("movies", "The Glass Orchard") },
      { type: "series", id: await browser.find("series", "Harbor Lights") },
    ])
      await browser.send("POST", "/api/v1/watchlist-items", { target, saved: true });
    await browser.send("POST", "/api/v1/webhook-subscriptions", {
      url: WEBHOOK_URL,
      eventTypes: ["foxytail.request.created", "foxytail.request.completed"],
    });
    await browser.send("POST", "/api/v1/collections", {
      libraryId: libraries.get("Films"),
      name: "Rainy Sunday",
    });
    const tokens = new Map<string, string>();
    for (const scopes of SCOPE_SETS) {
      const created = await browser.send<{ token: string }>("POST", "/api/v1/access-tokens", {
        name: `Evaluation ${scopes.join(" ")}`,
        scopes,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      });
      tokens.set(scopes.join(" "), created.token);
    }
    return tokens;
  } finally {
    await server.stop();
  }
}
