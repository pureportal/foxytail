import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { completedDownload } from "../fixtures/completed-download.ts";
import { sectionFolder } from "../support/library-sections.ts";
import { androidShellArgument } from "./arguments.mjs";

const serial = process.env.NATIVE_TEST_SERIAL;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(process.env.ANDROID_HOME, "Set ANDROID_HOME");
const flavors = (process.env.NATIVE_IMPORT_FLAVORS ?? "phone,tv").split(",");
assert(flavors.length && flavors.every((flavor) => ["phone", "tv"].includes(flavor)));
assert.equal(new Set(flavors).size, flavors.length, "Choose each client variant once");
const execute = promisify(execFile);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
async function command(args, timeout = 60000) {
  const pending = execute(adb, ["-s", serial, ...args], {
    timeout,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
  if (args[0] === "shell" && args[1] === "am" && args[2] === "instrument") {
    let buffer = "";
    pending.child.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines)
        if (line.startsWith("INSTRUMENTATION_STATUS: foxytail_phase="))
          process.stdout.write(line + "\n");
    });
  }
  const { stdout } = await pending;
  return stdout;
}
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
const shellProbe = "A title's spaces; $(printf injected) & | < > 星界";
assert.equal(
  await command(["shell", "printf", "%s", androidShellArgument(shellProbe)]),
  shellProbe,
);
await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
await command(["shell", "wm", "dismiss-keyguard"]);
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { api, database, schema, origin, close } = await import("./start.mjs");
const data = path.resolve("data", schema);
const directory = path.resolve("test-results", "native-import-review", schema);
const results = [];
const artifacts = {};
async function requestAtStatus(id, status) {
  const deadline = performance.now() + 30000;
  while (performance.now() < deadline) {
    const detail = await api(`/api/v1/requests/${id}`);
    if (detail.request.status === status) return detail;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`The reviewed native import did not reach ${status}.`);
}
try {
  await mkdir(directory, { recursive: true });
  const identity = await api("/api/v1/auth/me");
  for (const flavor of flavors) {
    const application = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
    for (const file of [
      path.resolve(
        "apps/android/android/app/build/outputs/apk",
        flavor,
        "debug",
        `app-${flavor}-debug.apk`,
      ),
      path.resolve(
        "apps/android/android/app/build/outputs/apk/androidTest",
        flavor,
        "debug",
        `app-${flavor}-debug-androidTest.apk`,
      ),
    ]) {
      artifacts[path.relative(process.cwd(), file).replaceAll(path.sep, "/")] = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
      await command(["install", "-r", file]);
    }
    for (const target of [application, `${application}.test`])
      assert.equal(
        (await command(["shell", "cmd", "package", "compile", "-m", "speed", "-f", target])).trim(),
        "Success",
      );
    for (const [kind, numbering, season, numbers] of [
      ["series", "season", 1, [1, 2]],
      ["anime", "absolute", 0, [21, 22]],
      ["movie", "none", null, []],
    ]) {
      process.stdout.write(`Preparing installed native ${flavor} ${kind} import review.\n`);
      assert.equal((await command(["shell", "pm", "clear", application])).trim(), "Success");
      const acquisition = randomUUID();
      const request = randomUUID();
      const title = `Native ${flavor} ${kind} import`;
      const libraryName = `Imported ${flavor} ${kind}`;
      const root = path.join(data, `imported-${flavor}-${kind}`);
      const incoming = path.join(data, `incoming-${acquisition}`);
      const source = path.join(incoming, `foxytail-${acquisition}`);
      await mkdir(source, { recursive: true });
      await mkdir(root, { recursive: true });
      await copyFile(
        path.join(data, "movies", "Synthetic Movie.mp4"),
        path.join(source, "Review.mp4"),
      );
      const caption = "1\n00:00:00,000 --> 00:00:12,000\nReviewed native caption\n";
      await writeFile(path.join(source, "Review.en.srt"), caption);
      const original = createHash("sha256")
        .update(await readFile(path.join(source, "Review.mp4")))
        .digest("hex");
      const service = await completedDownload(acquisition);
      let integration;
      let instrumented = false;
      try {
        const library = await api("/api/v1/libraries", "POST", {
          name: libraryName,
          roots: [{ folder: root }],
        });
        integration = await api("/api/v1/integrations", "POST", {
          name: title,
          kind: "sabnzbd",
          base_url: service.url,
          secret: service.secret,
          options: { download_path: { remote_root: "/downloads", local_root: incoming } },
        });
        const provider = kind === "anime" ? "anilist" : "tmdb";
        const entity = kind === "movie" ? "movie" : kind === "anime" ? "anime" : "tv";
        const snapshot = {
          provider,
          reference: { entity, id: "802001", locale: "en-US" },
          fields: { title },
          external_ids: { [`${provider}:${entity}`]: { entity, id: "802001" } },
          fetched_at: new Date().toISOString(),
          attribution: provider,
        };
        await database.query(
          `INSERT INTO "${schema}".requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,$3,$4,'validating',$5,$6)`,
          [
            request,
            identity.profile_id,
            kind,
            title,
            kind === "series" ? { type: "season", season: 1 } : { type: "title" },
            snapshot,
          ],
        );
        await database.query(
          `INSERT INTO "${schema}".request_interests(request_id,profile_id) VALUES($1,$2)`,
          [request, identity.profile_id],
        );
        for (const number of numbers)
          await database.query(
            `INSERT INTO "${schema}".request_episodes(request_id,season,episode,title) VALUES($1,$2,$3,$4)`,
            [request, season, number, number === numbers[0] ? "First episode" : "Second episode"],
          );
        await database.query(
          `INSERT INTO "${schema}".acquisitions(id,request_id,integration_id,library_id,fingerprint,nzo_id,status,source_directory) VALUES($1,$2,$3,$4,$5,$5,'validating',$6)`,
          [
            acquisition,
            request,
            integration.id,
            library.id,
            acquisition,
            `/downloads/foxytail-${acquisition}`,
          ],
        );
        await api(`/api/v1/integrations/${integration.id}/action`, "POST", {
          action: "import",
          nzo_id: acquisition,
          library_id: library.id,
        });
        const pending = await requestAtStatus(request, "needs_attention");
        assert.equal(pending.request.reason, "import_identity_review");
        const review = await api(
          `/api/v1/integrations/${integration.id}/downloads/${acquisition}/import-review`,
        );
        assert.equal(review.episode_numbering, numbering === "none" ? null : numbering);
        assert.equal(review.files.length, 1);
        assert.deepEqual(
          review.files[0].subtitles.map((subtitle) => subtitle.path),
          ["Review.en.srt"],
        );
        const downloads = await api(`/api/v1/integrations/${integration.id}/queue`);
        const downloadable = downloads.history.find((download) => download.nzo_id === acquisition);
        assert(downloadable, "Reviewed download is absent from the actual history response");
        assert.equal(downloadable.status, "Failed");
        assert.equal(downloadable.import_state, "needs_attention");
        assert.equal(downloadable.request_id, request);
        await writeFile(
          path.join(directory, `${flavor}-${kind}-history-before-ui.json`),
          JSON.stringify(downloadable, null, 2) + "\n",
        );
        const started = performance.now();
        instrumented = true;
        const output = await command(
          [
            "shell",
            "am",
            "instrument",
            "-w",
            "-r",
            "-e",
            "class",
            "net.foxytail.media.VideoImportReviewTest",
            "-e",
            "serverUrl",
            androidShellArgument(origin.origin),
            "-e",
            "requestTitle",
            androidShellArgument(title),
            "-e",
            "libraryName",
            androidShellArgument(libraryName),
            "-e",
            "numbering",
            numbering,
            `${application}.test/androidx.test.runner.AndroidJUnitRunner`,
          ],
          180000,
        );
        await writeFile(path.join(directory, `${flavor}-${kind}.log`), output);
        assert.match(output, /OK \(1 test\)/);
        assert.doesNotMatch(output, /FAILURES!!!|INSTRUMENTATION_FAILED|Process crashed/);
        const detail = await requestAtStatus(request, "available");
        assert.equal(detail.items.length, 1);
        const acquired = (
          await database.query(
            `SELECT details->'import_confirmation' confirmation,status FROM "${schema}".acquisitions WHERE id=$1`,
            [acquisition],
          )
        ).rows[0];
        assert.equal(acquired.status, "imported");
        assert.equal(acquired.confirmation.manifest_hash, review.manifest_hash);
        assert.deepEqual(acquired.confirmation.files, [
          { file_index: 0, season: numbering === "season" ? season : null, episodes: numbers },
        ]);
        const files = (
          await database.query(
            `SELECT path FROM "${schema}".media_files WHERE item_id=$1 AND available`,
            [detail.items[0].id],
          )
        ).rows;
        assert.equal(files.length, 1);
        const resolved = await realpath(files[0].path);
        const relative = path.relative(await realpath(sectionFolder(root, kind)), resolved);
        assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative));
        assert.equal(
          createHash("sha256")
            .update(await readFile(resolved))
            .digest("hex"),
          original,
        );
        assert.equal(
          createHash("sha256")
            .update(await readFile(path.join(source, "Review.mp4")))
            .digest("hex"),
          original,
        );
        const captions = (
          await database.query(
            `SELECT path FROM "${schema}".media_subtitles WHERE file_id IN (SELECT id FROM "${schema}".media_files WHERE item_id=$1) AND available`,
            [detail.items[0].id],
          )
        ).rows;
        assert.equal(captions.length, 1);
        assert.equal(await readFile(captions[0].path, "utf8"), caption);
        results.push({
          flavor,
          kind,
          numbering,
          originalSha256: original,
          manifestBound: true,
          captionPreserved: true,
          elapsedMillis: Math.round(performance.now() - started),
        });
        process.stdout.write(`Installed native ${flavor} ${kind} import review passed.\n`);
      } catch (error) {
        await writeFile(
          path.join(directory, `${flavor}-${kind}-failure.txt`),
          String(error.stack ?? error),
        );
        if (instrumented) {
          await command(["shell", "am", "force-stop", application]);
          await command([
            "pull",
            `/sdcard/Android/data/${application}/files`,
            path.join(directory, `${flavor}-${kind}-failure`),
          ]).catch(() =>
            process.stderr.write("Native import diagnostics could not be retrieved.\n"),
          );
        }
        throw error;
      } finally {
        try {
          if (integration)
            await database.query(`UPDATE "${schema}".integrations SET enabled=false WHERE id=$1`, [
              integration.id,
            ]);
        } finally {
          await service.close();
        }
      }
    }
  }
  const evidence =
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        scope: flavors.length === 2 ? "full" : "partial",
        schema,
        serial,
        trustedTls: true,
        artifacts,
        results,
        acquisitionSource: "Controlled completed-download protocol fixture and actual media files",
        caseIsolation:
          "Fresh application data and independent administration consent per import case",
        qualifiesNntpRetrieval: false,
        qualifiesSavedServerReconnection: false,
        qualifiesPhysicalPlayback: false,
        qualifiesTvRemoteInput: false,
      },
      null,
      2,
    ) + "\n";
  await writeFile(path.join(directory, "evidence.json"), evidence);
  await writeFile("test-results/native-import-review.json", evidence);
} finally {
  await close();
}
