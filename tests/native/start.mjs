import { config } from "dotenv";
import { randomBytes, X509Certificate, randomInt } from "node:crypto";
import { spawn } from "node:child_process";
import { cp, readFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import pg from "pg";
import teardown from "../teardown.mjs";
import { createMusicCatalog } from "../fixtures/music-catalog.ts";
import { sectionFolder } from "../support/library-sections.ts";

config({ quiet: true });
if (![undefined, "true", "false"].includes(process.env.NATIVE_TEST_CONNECTION_ONLY))
  throw new Error("Invalid native connection fixture setting");
const connectionOnly = process.env.NATIVE_TEST_CONNECTION_ONLY === "true";
const schema = process.env.NATIVE_TEST_SCHEMA ?? `e2e_${randomBytes(8).toString("hex")}`;
if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid native test schema");
const password = randomBytes(24).toString("hex");
const pin = String(randomInt(10_000_000, 100_000_000));
const origin = new URL(process.env.NATIVE_TEST_ORIGIN ?? "https://10.0.2.2:18496");
if (
  origin.protocol !== "https:" ||
  origin.username ||
  origin.password ||
  origin.pathname !== "/" ||
  origin.search ||
  origin.hash
)
  throw new Error("NATIVE_TEST_ORIGIN must be an HTTPS origin");
const tls = {};
for (const [name, setting] of [
  ["ca", "NATIVE_TEST_TLS_CA"],
  ["cert", "NATIVE_TEST_TLS_CERT"],
  ["key", "NATIVE_TEST_TLS_KEY"],
]) {
  if (!process.env[setting]) throw new Error(`Missing ${setting}`);
  tls[name] = await readFile(process.env[setting]);
}
for (const [name, bytes] of [
  ["CA", tls.ca],
  ["server", tls.cert],
]) {
  const certificate = new X509Certificate(bytes);
  const now = Date.now();
  if (Date.parse(certificate.validFrom) > now || Date.parse(certificate.validTo) <= now)
    throw new Error(
      `Native test ${name} certificate is outside its validity period. Use a current certificate.`,
    );
}
Object.assign(process.env, {
  MEDIA_DB_SCHEMA: schema,
  MEDIA_LIBRARY_ROOTS: path.resolve("data", schema),
  MEDIA_ARTWORK_ROOT: "artwork",
  E2E_PORT: process.env.NATIVE_TEST_BACKEND_PORT ?? "18097",
  E2E_ADMIN_PASSWORD: password,
  E2E_PUBLIC_BASE_URL: origin.origin,
  E2E_MEDIA_FIXTURES: connectionOnly ? "false" : "true",
});
const upstreamPort = Number(process.env.E2E_PORT);
const proxyPort = Number(origin.port || "443");
if (
  !Number.isInteger(upstreamPort) ||
  upstreamPort < 1024 ||
  upstreamPort > 65535 ||
  proxyPort === upstreamPort
)
  throw new Error("Invalid native test ports");
let cookie = "";
let csrf = "";
async function api(route, method = "GET", body, token) {
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        hostname: "127.0.0.1",
        port: proxyPort,
        path: route,
        method,
        ca: tls.ca,
        headers: {
          Origin: origin.origin,
          ...(token
            ? { Authorization: `Bearer ${token}` }
            : cookie
              ? { Cookie: cookie, "X-CSRF-Token": csrf }
              : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
      },
      (response) => {
        let value = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          value += chunk;
          if (value.length > 4 * 1024 * 1024)
            request.destroy(new Error("Oversized native test response"));
        });
        response.on("end", () => {
          if (response.statusCode < 200 || response.statusCode > 299)
            return reject(
              new Error(`Native fixture API failed: ${method} ${route} (${response.statusCode})`),
            );
          if (response.headers["set-cookie"])
            cookie = response.headers["set-cookie"].map((entry) => entry.split(";")[0]).join("; ");
          try {
            resolve(value ? JSON.parse(value) : null);
          } catch {
            reject(new Error("Invalid native test response"));
          }
        });
        response.on("error", reject);
      },
    );
    request.setTimeout(20000, () => request.destroy(new Error("Native test request timed out")));
    request.on("error", reject);
    if (body) request.write(JSON.stringify(body));
    request.end();
  });
}
let available = true;
const proxies = new Set();
const requestObservers = new Set();
function observeApiRequests(pathname, listener) {
  if (
    (!pathname.startsWith("/api/v1/") && pathname !== "/.well-known/media-platform") ||
    pathname.includes("?")
  )
    throw new Error("Invalid observed API path");
  const observer = { pathname, listener };
  requestObservers.add(observer);
  return () => requestObservers.delete(observer);
}
function forward(request, response) {
  if (!available) {
    response.writeHead(503, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ error: "fixture_unavailable" }));
    return;
  }
  const pathname = new URL(request.url, origin).pathname;
  const observers = [...requestObservers].filter((observer) => observer.pathname === pathname);
  const chunks = [];
  let bodyBytes = 0;
  if (observers.length)
    request.on("data", (chunk) => {
      bodyBytes += chunk.length;
      if (bodyBytes <= 8192) chunks.push(chunk);
      else chunks.length = 0;
    });
  const upstream = http.request(
    {
      hostname: "127.0.0.1",
      port: upstreamPort,
      path: request.url,
      method: request.method,
      headers: { ...request.headers, host: origin.host },
    },
    (result) => {
      for (const observer of observers)
        observer.listener({
          method: request.method,
          pathname,
          status: result.statusCode,
          body: bodyBytes <= 8192 ? Buffer.concat(chunks).toString("utf8") : null,
        });
      response.writeHead(result.statusCode, result.headers);
      result.pipe(response);
    },
  );
  upstream.setTimeout(20000, () => upstream.destroy());
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  response.on("close", () => upstream.destroy());
  request.pipe(upstream);
}
const proxy = https.createServer(tls, forward);
await new Promise((resolve, reject) => {
  proxy.once("error", reject);
  proxy.listen(proxyPort, "127.0.0.1", resolve);
});
proxies.add(proxy);
async function additionalOrigin() {
  const alias = https.createServer(tls, forward);
  await new Promise((resolve, reject) => {
    alias.once("error", reject);
    alias.listen(0, "127.0.0.1", resolve);
  });
  proxies.add(alias);
  const address = new URL(origin);
  address.port = String(alias.address().port);
  return address;
}
function setAvailable(value) {
  if (typeof value !== "boolean") throw new Error("Invalid native fixture availability");
  available = value;
}
const database = new pg.Pool({
  max: 1,
  connectionTimeoutMillis: 10000,
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
});
database.on("error", () => process.stderr.write("Native fixture database connection failed\n"));
const child = spawn(process.execPath, ["tests/start.mjs"], {
  env: process.env,
  stdio: ["ignore", "inherit", "inherit"],
  windowsHide: true,
});
let failure;
child.on("error", () => {
  failure = new Error("Native fixture process could not start");
});
child.on("exit", (code) => {
  failure = new Error(`Native fixture process stopped (${code})`);
});
let stopping = false;
let polling = false;
let timer;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  child.kill();
  try {
    await Promise.all(
      [...proxies].map((server) => {
        server.closeAllConnections();
        return new Promise((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }),
    );
  } finally {
    try {
      await database.end();
    } finally {
      await teardown();
    }
  }
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(
    signal,
    () =>
      void stop()
        .then(() => process.exit(0))
        .catch(() => process.exit(1)),
  );
try {
  let ready = false;
  let readinessError;
  for (let attempt = 0; attempt < 180; attempt++) {
    if (failure) throw failure;
    try {
      await api("/health/ready");
      ready = true;
      break;
    } catch (error) {
      readinessError = error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  if (!ready)
    throw new Error("Native fixture server did not become ready", { cause: readinessError });
  await createOwner();
  if (!connectionOnly) {
    for (const [name, kind, folder] of [
      ["Movies", "movie", "movies"],
      ["Music", "music", "music"],
      ["Series", "series", "series"],
      ["Private", "adult", "adult"],
    ]) {
      const root = path.resolve("data", schema, `native-${folder}`);
      await cp(path.resolve("data", schema, folder), sectionFolder(root, kind), {
        recursive: true,
      });
      await api("/api/v1/libraries", "POST", { name, roots: [{ folder: root }] });
    }
    await resetProtectedPin();
  }
  process.stdout.write(`Native fixture ready: ${origin.origin}; schema ${schema}\n`);
  if (process.env.NATIVE_TEST_AUTO_APPROVE !== "false")
    timer = setInterval(() => {
      if (polling || stopping) return;
      polling = true;
      void database
        .query(
          `SELECT user_code FROM ${schema}.pairing WHERE status='pending' AND expires_at>clock_timestamp() AND device_name IN ('Android','Android TV')`,
        )
        .then(async ({ rows }) => {
          for (const row of rows)
            await api("/api/v1/device-pairings/approve", "POST", { userCode: row.user_code });
        })
        .catch(() => process.stderr.write("Native test device approval failed\n"))
        .finally(() => {
          polling = false;
        });
    }, 1000);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  try {
    await stop();
  } catch (cleanupError) {
    throw new AggregateError([error, cleanupError], "Native fixture startup and cleanup failed");
  }
  throw error;
}

async function protocolDevice() {
  const challenge = await api("/api/v1/auth/device/start", "POST", {
    device_name: "Native playback protocol",
  });
  await api("/api/v1/device-pairings/approve", "POST", {
    user_code: challenge.user_code,
    administration: false,
  });
  const approved = await api("/api/v1/auth/device/poll", "POST", {
    device_code: challenge.device_code,
  });
  if (approved.status !== "approved" || !approved.access_token)
    throw new Error("Protocol device was not approved");
  await api("/api/v1/protected-libraries/unlock", "POST", { pin });
  let ordinary;
  let sensitive;
  let series;
  for (let attempt = 0; attempt < 60; attempt++) {
    const items = await api("/api/v1/items");
    ordinary = items.items.find((item) => item.title === "Synthetic Movie");
    sensitive = items.items.find((item) => item.title === "Private Fixture");
    series = (await api("/api/v1/series")).items.find(
      (entry) => entry.title === "Synthetic Series",
    );
    if (ordinary && sensitive && series?.available_count === 4) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!ordinary || !sensitive || series?.available_count !== 4)
    throw new Error("Protocol videos were not scanned");
  const music = (await api("/api/v1/items?section=music")).items.find(
    (item) => item.title === "Synthetic Track",
  );
  if (!music) throw new Error("Protocol music was not scanned");
  await api(`/api/v1/series/${series.id}/expected`, "PUT", {
    revision: 0,
    episodes: [{ season: 1, number: 4, title: "Native missing episode", air_date: "2100-01-01" }],
  });
  const identity = await api("/api/v1/me", "GET", undefined, approved.access_token);
  const movies = await api(
    "/api/v1/movies?query=Synthetic%20Movie",
    "GET",
    undefined,
    approved.access_token,
  );
  const movie = movies.items.find((entry) => entry.title === "Synthetic Movie");
  if (!movie) throw new Error("Protocol movie projection was not scanned");
  if (identity.admin || identity.unlocked)
    throw new Error("Protocol device received unexpected permissions");
  return {
    token: approved.access_token,
    profile: identity.profile_id,
    session: identity.session_id,
    permissionsVersion: identity.permissions_version,
    pin,
    movie: ordinary.id,
    movieWork: movie.id,
    sensitive: sensitive.id,
    series: series.id,
    music: music.id,
  };
}

async function prepareMusicBrowsing({ includePlaylists = true } = {}) {
  const queue = await api("/api/v1/music-queues/current");
  await api("/api/v1/music-queues/current", "PUT", {
    revision: queue.revision,
    items: [],
    position: 0,
    repeat_mode: "off",
    shuffle: false,
  });
  const catalog = await createMusicCatalog(schema, api, 260);
  if (!includePlaylists) return catalog;
  for (let index = 0; index < 260; index++)
    await api("/api/v1/playlists", "POST", {
      name: `Window Playlist ${String(index).padStart(3, "0")}`,
      definition: { kind: "manual", items: [] },
    });
  await api("/api/v1/playlists", "POST", {
    name: "Window All Tracks",
    definition: { kind: "manual", items: catalog.items.map((item) => item.id) },
  });
  return catalog;
}

async function resetProtectedPin() {
  await api("/api/v1/settings/protected-pin", "PUT", { pin });
}

async function createOwner() {
  const log = await readFile(path.resolve("data", schema, "serve.log"), "utf8");
  const token = [...log.matchAll(/#token=([\w-]+)/g)].at(-1)?.[1];
  if (!token) throw new Error("Native fixture server logged no setup link");
  await api("/auth/setup", "POST", {
    token,
    email: "e2e-admin@example.test",
    displayName: "e2e-admin",
    password,
  });
  csrf = (await api("/api/v1/me")).csrf;
  await api("/auth/settings", "PUT", { operator: "household" });
}

export {
  stop as close,
  origin,
  protocolDevice,
  prepareMusicBrowsing,
  api,
  database,
  schema,
  pin,
  additionalOrigin,
  setAvailable,
  resetProtectedPin,
  observeApiRequests,
  password,
};
