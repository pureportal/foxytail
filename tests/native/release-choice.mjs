import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { androidShellArgument } from "./arguments.mjs";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_RELEASE_FLAVOR;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
assert(process.env.ANDROID_HOME);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
async function command(args, timeout = 60000) {
  const remote =
    args[0] === "shell" ? ["shell", args.slice(1).map(androidShellArgument).join(" ")] : args;
  return (
    await execute(adb, ["-s", serial, ...remote], {
      windowsHide: true,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    })
  ).stdout;
}

function movieIndexer(release, query, nzb) {
  const secret = randomUUID();
  const queries = [];
  const grabs = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://fixture.invalid");
    response.setHeader("Content-Type", "application/xml");
    if (url.searchParams.get("apikey") !== secret) {
      response.writeHead(400).end("<error code='100'/>");
      return;
    }
    const kind = url.searchParams.get("t");
    if (kind === "caps") {
      response.end(
        "<caps><limits max='100' default='50'/><searching><search available='yes' supportedParams='q'/><movie-search available='yes' supportedParams='q'/></searching><categories><category id='2000' name='Movies'><subcat id='2040' name='HD'/></category></categories></caps>",
      );
      return;
    }
    if (kind === "get") {
      grabs.push(url.searchParams.get("id"));
      response.setHeader("Content-Type", "application/x-nzb");
      response.end(nzb);
      return;
    }
    const asked = url.searchParams.get("q") ?? "";
    queries.push(`${kind}|${asked}`);
    const items =
      asked === query
        ? `<item><title>${release}</title><guid>choice</guid><n:attr name="category" value="2040"/><n:attr name="size" value="1500000000"/></item>`
        : "";
    response.end(
      `<rss xmlns:n="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel><n:response offset="0" total="${items ? 1 : 0}"/>${items}</channel></rss>`,
    );
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        secret,
        queries,
        grabs,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      }),
    ),
  );
}

assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
const androidUser = (await command(["shell", "am", "get-current-user"])).trim();
assert.match(androidUser, /^\d+$/);
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { api, close, origin, schema } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-release-choice", schema);
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const title = "Native Parody";
const query = "Native parody uncut";
const release = "Native.Parody.DVDRip.XviD-GRP";
let indexer;
let failure;
try {
  await mkdir(directory, { recursive: true });
  indexer = await movieIndexer(
    release,
    query,
    await readFile("crates/server/tests/fixtures/valid.nzb", "utf8"),
  );
  await api("/api/v1/integrations", "POST", {
    kind: "newznab",
    name: "Native movie indexer",
    base_url: indexer.url,
    secret: indexer.secret,
  });
  const folder = path.resolve("data", schema, "choice");
  await mkdir(folder, { recursive: true });
  await api("/api/v1/libraries", "POST", {
    name: "Chosen movies",
    managed: true,
    folders: [{ kind: "movie", path: folder }],
  });
  const request = await api("/api/v1/requests", "POST", { title, kind: "movie" });
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ])
    await command(["install", "-r", path.resolve(file)]);
  await command(["shell", "am", "force-stop", id]);
  assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
  await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  const output = await command(
    [
      "shell",
      "am",
      "instrument",
      "--user",
      androidUser,
      "-w",
      "-r",
      "-e",
      "class",
      "net.foxytail.media.ReleaseChoiceTest#ownersSearchTheirOwnWordsAndDownloadBelowTheMinimum",
      "-e",
      "serverUrl",
      origin.origin,
      "-e",
      "requestTitle",
      title,
      "-e",
      "releaseTitle",
      release,
      "-e",
      "searchQuery",
      query,
      `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
    ],
    360000,
  );
  process.stdout.write(output);
  await writeFile(path.join(directory, "instrumentation.log"), output);
  await Promise.allSettled([
    command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, flavor)]),
  ]);
  assert.match(output, /OK \(1 test\)/);
  assert(indexer.queries.includes(`search|${query}`), JSON.stringify(indexer.queries));
  let detail;
  for (let attempt = 0; attempt < 150; attempt++) {
    detail = (await api(`/api/v1/requests/${request.id}`)).request;
    if (detail.status !== "monitoring") break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.notEqual(detail.status, "monitoring", JSON.stringify(detail));
  assert.deepEqual(indexer.grabs, ["choice"]);
  await writeFile(
    path.join(directory, "verification.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        flavor,
        queries: indexer.queries,
        grabs: indexer.grabs,
        status: detail.status,
      },
      null,
      2,
    ) + "\n",
  );
} catch (error) {
  failure = error;
} finally {
  const cleanup = await Promise.allSettled([
    command(["shell", "am", "force-stop", id]),
    close(),
    ...(indexer ? [indexer.close()] : []),
  ]);
  const errors = cleanup
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason);
  if (errors.length)
    failure = new AggregateError(
      [...(failure ? [failure] : []), ...errors],
      "Native release choice or cleanup failed",
    );
}
if (failure) throw failure;
console.log(`${flavor} installed release choice verified.`);
