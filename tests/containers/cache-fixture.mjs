import { config } from "dotenv";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, rm, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import pg from "pg";
import assert from "node:assert/strict";
import { forwardOwnedBridge } from "./bridge-forwarding.mjs";

const librarySections = [
  "Movies/TV",
  "Movies/Anime",
  "Movies/Adult",
  "Movies/Hentai",
  "Series/TV",
  "Series/Anime",
  "Series/Adult",
  "Series/Hentai",
  "Books/Books",
  "Books/Children",
  "Books/Comics",
  "Books/Manga",
  "Music",
];

export function libraryDirectories(...roots) {
  return roots.flatMap((root) => librarySections.map((section) => `${root}/${section}`));
}

export async function withCacheContainers(
  check,
  { allowLocalHttp = false, writableMedia = false } = {},
) {
  config({ quiet: true });
  for (const name of [
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_USERNAME",
    "DB_PASSWORD",
    "REDIS_HOST",
    "REDIS_PORT",
    "REDIS_PASSWORD",
    "MEDIA_MASTER_KEY",
    "MEDIA_FFMPEG",
    "FOXYTAIL_TEST_SERVER_IMAGE",
    "NATIVE_TEST_TLS_CA",
    "NATIVE_TEST_TLS_CERT",
    "NATIVE_TEST_TLS_KEY",
  ])
    assert(process.env[name], `${name} is required`);
  const execute = promisify(execFile);
  const distribution = process.env.FOXYTAIL_TEST_DOCKER_DISTRIBUTION;
  if (distribution) assert.equal(process.platform, "win32");
  const bridgeForwarding = process.env.FOXYTAIL_TEST_BRIDGE_FORWARDING;
  assert([undefined, "true", "false"].includes(bridgeForwarding));
  assert(
    bridgeForwarding !== "true" ||
      distribution ||
      (process.platform === "linux" && process.geteuid() === 0),
    "Bridge forwarding requires root on Linux or a configured WSL distribution",
  );
  const dockerCommand = distribution ? "wsl.exe" : "docker";
  const dockerPrefix = distribution
    ? [
        "-d",
        distribution,
        "--exec",
        "env",
        "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        "/usr/bin/docker",
      ]
    : [];
  if (process.env.FOXYTAIL_TEST_DOCKER_CONFIG)
    dockerPrefix.push("--config", process.env.FOXYTAIL_TEST_DOCKER_CONFIG);
  const docker = async (...args) =>
    (
      await execute(dockerCommand, [...dockerPrefix, ...args], {
        env: process.env,
        windowsHide: true,
        timeout: 180000,
        maxBuffer: 2 * 1024 * 1024,
      })
    ).stdout;
  const upstreamHost = distribution ? process.env.FOXYTAIL_TEST_DOCKER_ADDRESS : "127.0.0.1";
  assert.equal(
    isIP(upstreamHost ?? ""),
    4,
    "Set FOXYTAIL_TEST_DOCKER_ADDRESS to the WSL guest IPv4 address.",
  );
  const hostPath = async (file) =>
    distribution
      ? (
          await execute(
            "wsl.exe",
            [
              "-d",
              distribution,
              "--exec",
              "wslpath",
              "-a",
              "-u",
              path.resolve(file).replaceAll("\\", "/"),
            ],
            { windowsHide: true, timeout: 30000 },
          )
        ).stdout.trim()
      : path.resolve(file);
  const run = randomBytes(8).toString("hex");
  const schema = `cache_smoke_${run}`;
  const image = (
    await docker("image", "inspect", "--format", "{{.Id}}", process.env.FOXYTAIL_TEST_SERVER_IMAGE)
  ).trim();
  assert.match(image, /^sha256:[a-f0-9]{64}$/);
  const volumes = [
    `foxytail-cache-media-${run}`,
    `foxytail-cache-output-${run}`,
    `foxytail-cache-artwork-${run}`,
  ];
  const containers = [];
  const network = `foxytail-cache-network-${run}`;
  let networkCreated = false;
  let restoreForwarding;
  const dependencies = [
    ["DATABASE", "DB_HOST", "DB_PORT", "5432", "foxytail-database"],
    ["REDIS", "REDIS_HOST", "REDIS_PORT", "6379", "foxytail-redis"],
  ].flatMap(([kind, variable, portVariable, port, alias]) => {
    const container = process.env[`FOXYTAIL_TEST_${kind}_CONTAINER`];
    if (!container) return [];
    assert(!process.env[`FOXYTAIL_TEST_${kind}_HOST`], `Choose one ${kind} test address`);
    return [{ container, variable, portVariable, port, alias }];
  });
  const attachedDependencies = [];
  const apiName = `foxytail-cache-api-${run}`;
  const workerName = `foxytail-cache-worker-${run}`;
  const seedName = `foxytail-cache-seed-${run}`;
  const output = path.resolve("test-results");
  await mkdir(output, { recursive: true });
  const temporary = await mkdtemp(path.join(output, "container-cache-"));
  const movieFile = path.join(temporary, "Film.mkv");
  const binaryFile = path.join(temporary, "ffmpeg.bin");
  const ca = await readFile(process.env.NATIVE_TEST_TLS_CA);
  let upstream;
  const proxy = https.createServer(
    {
      key: await readFile(process.env.NATIVE_TEST_TLS_KEY),
      cert: await readFile(process.env.NATIVE_TEST_TLS_CERT),
    },
    (request, response) => {
      if (!upstream) {
        response.writeHead(503).end();
        return;
      }
      const forwarded = http.request(
        {
          host: upstreamHost,
          port: upstream,
          path: request.url,
          method: request.method,
          headers: request.headers,
        },
        (result) => {
          response.writeHead(result.statusCode, result.headers);
          result.pipe(response);
        },
      );
      forwarded.on("error", () => {
        if (!response.headersSent) response.writeHead(502);
        response.end();
      });
      request.pipe(forwarded);
    },
  );
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  const origin = `https://127.0.0.1:${proxy.address().port}`;
  Object.assign(process.env, {
    MEDIA_DB_SCHEMA: schema,
    MEDIA_DATA_ROOT: "/data",
    MEDIA_PUBLIC_BASE_URL: origin,
    MEDIA_LISTEN: "0.0.0.0:8096",
    MEDIA_ALLOW_LOCAL_HTTP: String(allowLocalHttp),
    MEDIA_AUTO_MIGRATE: "true",
    MEDIA_CACHE_MAX_BYTES: "67108864",
    MEDIA_CACHE_MIN_FREE_BYTES: "16777216",
    MEDIA_CACHE_RETENTION_SECONDS: "60",
    MEDIA_BOOTSTRAP_PASSWORD: randomBytes(24).toString("hex"),
    RUST_LOG: "info,notify::inotify=trace",
  });
  const settings = [
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_USERNAME",
    "DB_PASSWORD",
    "REDIS_HOST",
    "REDIS_PORT",
    "REDIS_PASSWORD",
    "MEDIA_MASTER_KEY",
    "MEDIA_DB_SCHEMA",
    "MEDIA_DATA_ROOT",
    "MEDIA_PUBLIC_BASE_URL",
    "MEDIA_LISTEN",
    "MEDIA_ALLOW_LOCAL_HTTP",
    "MEDIA_AUTO_MIGRATE",
    "MEDIA_CACHE_MAX_BYTES",
    "MEDIA_CACHE_MIN_FREE_BYTES",
    "MEDIA_CACHE_RETENTION_SECONDS",
    "MEDIA_BOOTSTRAP_PASSWORD",
    "RUST_LOG",
  ];
  if (distribution)
    process.env.WSLENV = [process.env.WSLENV, ...settings.map((name) => `${name}/u`)]
      .filter(Boolean)
      .join(":");
  const base = [
    "--network",
    network,
    "--user",
    "1000:1000",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--tmpfs",
    "/tmp:rw,nosuid,nodev,size=128m",
    "--memory",
    "512m",
    "--cpus",
    "2",
    ...settings.flatMap((name) => ["--env", name]),
    ...dependencies.flatMap(({ variable, portVariable, port, alias }) => [
      "--env",
      `${variable}=${alias}`,
      "--env",
      `${portVariable}=${port}`,
    ]),
    ...(process.env.FOXYTAIL_TEST_DATABASE_HOST
      ? ["--env", `DB_HOST=${process.env.FOXYTAIL_TEST_DATABASE_HOST}`]
      : []),
    ...(process.env.FOXYTAIL_TEST_REDIS_HOST
      ? ["--env", `REDIS_HOST=${process.env.FOXYTAIL_TEST_REDIS_HOST}`]
      : []),
  ];
  const media = (readonly = true) => [
    "--mount",
    `type=volume,src=${volumes[0]},dst=/data${readonly ? ",readonly" : ""}`,
  ];
  const cache = (readonly = true) => [
    "--mount",
    `type=volume,src=${volumes[1]},dst=/data/cache${readonly ? ",readonly" : ""}`,
  ];
  const artwork = (readonly = true) => [
    "--mount",
    `type=volume,src=${volumes[2]},dst=/data/artwork${readonly ? ",readonly" : ""}`,
  ];
  let cookie, csrf;
  async function request(route, method = "GET", body, headers = {}, authenticated = true) {
    return await new Promise((resolve, reject) => {
      const bytes = body === undefined ? undefined : JSON.stringify(body);
      const call = https.request(
        `${origin}${route}`,
        {
          ca,
          method,
          headers: {
            Origin: origin,
            ...(authenticated && cookie ? { Cookie: cookie, "X-CSRF-Token": csrf } : {}),
            ...(bytes
              ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(bytes) }
              : {}),
            ...headers,
          },
        },
        (response) => {
          const chunks = [];
          response.on("data", (chunk) => chunks.push(chunk));
          response.on("end", () =>
            resolve({
              status: response.statusCode,
              headers: response.headers,
              body: Buffer.concat(chunks),
            }),
          );
        },
      );
      call.on("error", reject);
      call.setTimeout(15000, () => call.destroy(new Error("Cache smoke request timed out")));
      call.end(bytes);
    });
  }
  async function api(route, method = "GET", body) {
    const result = await request(route, method, body);
    assert.equal(result.status, 200, `API status for ${route}`);
    return JSON.parse(result.body);
  }
  async function until(condition) {
    const deadline = performance.now() + 60000;
    while (performance.now() < deadline) {
      if (await condition()) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Cache smoke condition timed out");
  }
  const route = (url) => {
    const parsed = new URL(url, origin);
    assert.equal(parsed.origin, origin);
    return parsed.pathname + parsed.search;
  };
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  const artifact = async (session) =>
    (
      await db.query(
        `SELECT a.id,a.generation,a.engine_signature,a.bytes,a.state FROM "${schema}".playback_artifacts a JOIN "${schema}".playback_sessions p ON p.artifact_id=a.id WHERE p.id=$1`,
        [session.session_id],
      )
    ).rows[0];

  let failure;
  const cleanup = [];
  try {
    await db.connect();
    await docker(
      "network",
      "create",
      "--label",
      `net.foxytail.verification=${run}`,
      "--opt",
      `com.docker.network.bridge.name=ft-${run.slice(0, 12)}`,
      network,
    );
    networkCreated = true;
    if (bridgeForwarding === "true")
      restoreForwarding = await forwardOwnedBridge({
        network,
        owner: run,
        docker,
        run: async (...args) =>
          (
            await execute(
              distribution ? "wsl.exe" : args[0],
              distribution
                ? ["-d", distribution, "--user", "root", "--exec", ...args]
                : args.slice(1),
              { windowsHide: true, timeout: 30000, maxBuffer: 32768 },
            )
          ).stdout,
      });
    for (const dependency of dependencies) {
      await docker(
        "network",
        "connect",
        "--gw-priority",
        "-1",
        "--alias",
        dependency.alias,
        network,
        dependency.container,
      );
      attachedDependencies.push(dependency.container);
    }
    for (const volume of volumes) await docker("volume", "create", volume);
    await docker(
      "run",
      "--rm",
      "--network",
      "none",
      "--user",
      "0:0",
      ...media(false),
      ...cache(false),
      ...artwork(false),
      "--entrypoint",
      "sh",
      image,
      "-c",
      `mkdir -p ${libraryDirectories("/data/music", "/data/movies").join(" ")} /data/cache /data/artwork && chown -R 1000:1000 /data`,
    );
    await docker(
      "run",
      "--rm",
      ...base,
      ...media(false),
      "--entrypoint",
      "ffmpeg",
      image,
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=duration=2",
      "-c:a",
      "flac",
      "/data/music/Music/Track.flac",
    );
    await execute(
      process.env.MEDIA_FFMPEG,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=128x72:rate=24:duration=3",
        "-f",
        "lavfi",
        "-i",
        "sine=duration=3",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-c:a",
        "aac",
        movieFile,
      ],
      { windowsHide: true },
    );
    containers.push(seedName);
    await docker(
      "run",
      "--detach",
      "--name",
      seedName,
      "--network",
      "none",
      ...media(false),
      "--entrypoint",
      "sh",
      image,
      "-c",
      "sleep 300",
    );
    await docker("cp", await hostPath(movieFile), `${seedName}:/data/movies/Movies/TV/Film.mkv`);
    await docker(
      "exec",
      seedName,
      "sh",
      "-c",
      "printf '%s\\n' 'ffconcat version 1.0' 'file Film.mkv' > /data/movies/Movies/TV/Indirect.mp4",
    );
    await docker(
      "exec",
      "--user",
      "0:0",
      seedName,
      "chown",
      "1000:1000",
      "/data/movies/Movies/TV/Film.mkv",
    );
    await docker("rm", "--force", "--volumes", seedName);
    containers.splice(containers.indexOf(seedName), 1);
    await docker(
      "run",
      "--rm",
      ...base,
      ...media(),
      ...cache(),
      ...artwork(),
      image,
      "admin",
      "bootstrap",
      "--username",
      "cache-admin",
    );
    containers.push(apiName, workerName);
    await docker(
      "run",
      "--detach",
      "--name",
      apiName,
      ...base,
      ...media(),
      ...cache(),
      ...artwork(),
      "--env",
      "MEDIA_HW_ENCODER=h264_nvenc",
      "--publish",
      `${upstreamHost}::8096`,
      image,
      "serve",
    );
    await docker(
      "run",
      "--detach",
      "--name",
      workerName,
      ...base,
      ...media(!writableMedia),
      ...cache(false),
      ...artwork(false),
      "--env",
      "MEDIA_ALLOW_CPU_TRANSCODE=true",
      image,
      "worker",
    );
    upstream = Number((await docker("port", apiName, "8096/tcp")).trim().split(":").at(-1));
    await until(async () => (await request("/health/ready")).status === 200);
    const login = await request("/api/v1/auth/login", "POST", {
      username: "cache-admin",
      password: process.env.MEDIA_BOOTSTRAP_PASSWORD,
    });
    assert.equal(login.status, 200);
    cookie = login.headers["set-cookie"].map((value) => value.split(";")[0]).join("; ");
    csrf = JSON.parse(login.body).csrf;
    await check({
      run,
      image,
      schema,
      origin,
      output,
      db,
      docker,
      hostPath,
      movieFile,
      binaryFile,
      request,
      route,
      api,
      until,
      artifact,
      apiName,
      workerName,
    });
  } catch (error) {
    failure = error;
    for (const name of [apiName, workerName].filter((name) => containers.includes(name))) {
      const diagnostics = {};
      for (const [label, args] of [
        ["state", ["inspect", "--format", "{{json .State}}", name]],
        ["logs", ["logs", "--tail", "300", name]],
        ["health", ["exec", name, "timeout", "10s", "media-server", "healthcheck"]],
      ]) {
        try {
          const result = await execute(dockerCommand, [...dockerPrefix, ...args], {
            env: process.env,
            windowsHide: true,
            timeout: 30000,
            maxBuffer: 2 * 1024 * 1024,
          });
          diagnostics[label] = { code: 0, stdout: result.stdout, stderr: result.stderr };
        } catch (capture) {
          diagnostics[label] = {
            code: capture.code,
            stdout: capture.stdout,
            stderr: capture.stderr,
          };
        }
      }
      let report = JSON.stringify(diagnostics, null, 2);
      for (const key of [
        "DB_PASSWORD",
        "REDIS_PASSWORD",
        "MEDIA_MASTER_KEY",
        "MEDIA_BOOTSTRAP_PASSWORD",
      ])
        if (process.env[key]) report = report.replaceAll(process.env[key], "[redacted]");
      try {
        await writeFile(path.join(output, `container-runtime-${run}-${name}.json`), report + "\n");
      } catch (capture) {
        cleanup.push(capture);
      }
    }
  } finally {
    for (const name of containers.reverse())
      try {
        await docker("rm", "--force", "--volumes", name);
      } catch (cause) {
        cleanup.push(new Error("Owned cache container cleanup failed", { cause }));
      }
    proxy.closeAllConnections();
    await new Promise((resolve) => proxy.close(resolve));
    for (const name of attachedDependencies.reverse())
      try {
        await docker("network", "disconnect", "--force", network, name);
      } catch (cause) {
        cleanup.push(new Error("Test dependency network cleanup failed", { cause }));
      }
    if (restoreForwarding)
      try {
        await restoreForwarding();
      } catch (cause) {
        cleanup.push(new Error("Owned cache bridge forwarding cleanup failed", { cause }));
      }
    if (networkCreated)
      try {
        await docker("network", "rm", network);
      } catch (cause) {
        cleanup.push(new Error("Owned cache network cleanup failed", { cause }));
      }
    for (const volume of volumes)
      try {
        await docker("volume", "rm", volume);
      } catch (cause) {
        cleanup.push(new Error("Owned cache volume cleanup failed", { cause }));
      }
    try {
      await db.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
    } catch (cause) {
      cleanup.push(new Error("Owned cache schema cleanup failed", { cause }));
    }
    await db.end();
    assert.equal(path.dirname(temporary), output);
    assert(path.basename(temporary).startsWith("container-cache-"));
    await rm(temporary, { recursive: true, force: true });
  }
  if (failure) cleanup.unshift(failure);
  if (cleanup.length) throw new AggregateError(cleanup, "Container cache verification failed");
}
