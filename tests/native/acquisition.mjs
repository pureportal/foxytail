import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rm, realpath } from "node:fs/promises";
import path from "node:path";
import { newznabFixture } from "../fixtures/newznab.ts";
import { providerCacheSignature } from "../fixtures/provider-cache.ts";
import { sectionFolder } from "../support/library-sections.ts";
import { androidShellArgument } from "./arguments.mjs";

const serial = process.env.NATIVE_TEST_SERIAL;
assert.match(serial ?? "", /^emulator-\d+$/);
assert.match(process.env.NATIVE_TEST_SCHEMA ?? "", /^e2e_[a-f0-9]{16}$/);
for (const name of [
  "ANDROID_HOME",
  "SAB_DOWNLOAD_TEST_URL",
  "SAB_DOWNLOAD_TEST_API_KEY",
  "E2E_SAB_INCOMING",
  "NNTP_TEST_SHA256",
])
  assert(process.env[name], `${name} is required`);
const execute = promisify(execFile);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const command = async (...args) => {
  try {
    const result = await execute(adb, ["-s", serial, ...args], {
      timeout: 360000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    return result.stdout;
  } catch (error) {
    throw new Error(`ADB ${args[0]} failed (${error.code ?? "unknown"})`);
  }
};
assert.equal((await command("shell", "getprop", "sys.boot_completed")).trim(), "1");
await command("shell", "input", "keyevent", "KEYCODE_WAKEUP");
await command("shell", "wm", "dismiss-keyguard");
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { close, origin, api, database, schema, pin } = await import("./start.mjs");
const incoming = path.resolve(process.env.E2E_SAB_INCOMING);
assert.equal(incoming, path.resolve("data", schema, "incoming"));
const service = new URL("api", process.env.SAB_DOWNLOAD_TEST_URL.replace(/\/$/, "") + "/");
const owned = new Set();
const results = [];
const artifacts = {};
const uploadOnly = process.env.NATIVE_ACQUISITION_UPLOAD_ONLY === "true";
let paused = false;
const sab = async (fields) => {
  const response = await fetch(service, {
    method: "POST",
    body: new URLSearchParams({
      apikey: process.env.SAB_DOWNLOAD_TEST_API_KEY,
      output: "json",
      ...fields,
    }),
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(response.status, 200, "SABnzbd fixture did not respond");
  return await response.json();
};
async function instrument(id, test, title, extra = [], expected = 1) {
  const result = await command(
    "shell",
    "am",
    "instrument",
    "-w",
    "-r",
    "-e",
    "class",
    `net.foxytail.media.${test}`,
    "-e",
    "serverUrl",
    origin.origin,
    "-e",
    "requestTitle",
    androidShellArgument(title),
    ...extra.map((value, index) => (index % 3 === 2 ? androidShellArgument(value) : value)),
    `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
  );
  process.stdout.write(result);
  if (!new RegExp(`OK \\(${expected} tests?\\)`).test(result)) {
    const artifacts = path.resolve("test-results", "native-acquisition", schema, id);
    await mkdir(artifacts, { recursive: true });
    await writeFile(path.join(artifacts, `${test}.log`), result);
    await command("pull", `/sdcard/Android/data/${id}/files`, artifacts);
  }
  assert(
    new RegExp(`OK \\(${expected} tests?\\)`).test(result) &&
      !/FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/.test(result),
    `${test} failed`,
  );
}
const nzb = () =>
  `<?xml version="1.0"?><nzb xmlns="http://www.newzbin.com/DTD/2003/nzb"><file poster="fixture" date="${Math.floor(Date.now() / 1000)}" subject='"track.flac" yEnc (1/1)'><groups><group>alt.binaries.foxytail-fixture</group></groups><segments><segment bytes="100000" number="1">foxytail-fixture-${randomUUID()}@media.invalid</segment></segments></file></nzb>`;
try {
  assert.equal((await sab({ mode: "version" })).version, "5.1.3");
  const downloader = await api("/api/v1/integrations", "POST", {
    kind: "sabnzbd",
    name: "Native SABnzbd",
    base_url: process.env.SAB_DOWNLOAD_TEST_URL,
    secret: process.env.SAB_DOWNLOAD_TEST_API_KEY,
    options: { download_path: { remote_root: "/downloads", local_root: incoming } },
  });
  for (const flavor of (process.env.NATIVE_ACQUISITION_FLAVORS ?? "phone,tv").split(",")) {
    assert(["phone", "tv"].includes(flavor));
    const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
    const existingDevices = new Set(
      (await database.query(`SELECT id FROM "${schema}".sessions WHERE device`)).rows.map(
        (session) => session.id,
      ),
    );
    const apks = path.resolve("apps/android/android/app/build/outputs/apk");
    for (const file of [
      path.join(apks, flavor, "debug", `app-${flavor}-debug.apk`),
      path.join(apks, "androidTest", flavor, "debug", `app-${flavor}-debug-androidTest.apk`),
    ]) {
      artifacts[path.relative(process.cwd(), file).replaceAll(path.sep, "/")] = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
      await command("install", "-r", file);
    }
    assert.equal((await command("shell", "pm", "clear", id)).trim(), "Success");
    for (const application of [id, `${id}.test`])
      assert.equal(
        (
          await command("shell", "cmd", "package", "compile", "-m", "speed", "-f", application)
        ).trim(),
        "Success",
      );
    const title = `Native acquisition ${flavor}`;
    const root = path.resolve("data", schema, `native-library-${flavor}`);
    await mkdir(root);
    const libraryName = `Native library ${flavor}`;
    const library = await api("/api/v1/libraries", "POST", {
      name: libraryName,
      roots: [{ folder: root }],
    });
    const indexer = await newznabFixture(title, nzb());
    let integration;
    let provider;
    let hash = null;
    try {
      integration = await api("/api/v1/integrations", "POST", {
        kind: "newznab",
        name: `Native indexer ${flavor}`,
        base_url: indexer.url,
        secret: indexer.secret,
      });
      const providerName = `Native MusicBrainz ${flavor}`;
      provider = await api("/api/v1/integrations", "POST", {
        kind: "musicbrainz",
        name: providerName,
        base_url: "https://musicbrainz.org",
        secret: "",
        options: { cache_ttl_seconds: 3600, contact: "fixture@example.invalid" },
      });
      const signature = await providerCacheSignature(database, schema, provider.id);
      for (const locale of ["en", "en-US"]) {
        const reference = {
          entity: "release-group",
          id: `00000000-0000-4000-8000-${flavor === "phone" ? "000000000042" : "000000000043"}`,
          locale,
        };
        const patch = {
          provider: "musicbrainz",
          reference,
          fields: { title },
          external_ids: {
            "musicbrainz:release-group": { entity: reference.entity, id: reference.id },
          },
          fetched_at: new Date().toISOString(),
          attribution: "MusicBrainz",
        };
        await database.query(
          `INSERT INTO "${schema}".provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'release-group',$2,$3,$4,now()+interval '1 hour',$5)`,
          [provider.id, reference.id, locale, patch, signature],
        );
        const hash = createHash("sha256")
          .update(JSON.stringify(["music", "release-group", title, locale, 1]))
          .digest("hex");
        const page = {
          page: 1,
          next_page: null,
          items: [
            {
              provider: "musicbrainz",
              reference,
              kind: "music",
              title,
              original_title: null,
              year: null,
              artist: "Native fixture artist",
              disambiguation: null,
            },
          ],
        };
        await database.query(
          `INSERT INTO "${schema}".provider_search_cache(integration_id,query_hash,results,expires_at,configuration_signature) VALUES($1,$2,$3,now()+interval '1 hour',$4)`,
          [provider.id, hash, page, signature],
        );
      }
      await instrument(id, "ClientStartupTest", title);
      await instrument(id, "CredentialStoreTest", title, [], 2);
      await instrument(id, "NzbInputBoundaryTest", title, [], 2);
      if (!uploadOnly) {
        await instrument(id, "AcquisitionWorkflowTest", title, [
          "-e",
          "libraryName",
          libraryName,
          "-e",
          "providerName",
          providerName,
        ]);
        const request = (await api("/api/v1/requests")).find((request) => request.title === title);
        assert.equal(request.status, "available");
        const acquired = await database.query(
          `SELECT a.id,a.nzo_id,a.status,a.library_id,a.release_id,a.details->'import_confirmation' confirmation FROM "${schema}".acquisitions a WHERE request_id=$1`,
          [request.id],
        );
        assert.equal(acquired.rowCount, 1);
        const acquisition = acquired.rows[0];
        owned.add(acquisition.nzo_id);
        assert.equal(acquisition.status, "imported");
        assert.equal(acquisition.library_id, library.id);
        assert(acquisition.release_id);
        assert.equal(acquisition.confirmation.identity_confirmed, true);
        assert.match(acquisition.confirmation.manifest_hash, /^[a-f0-9]{64}$/);
        const monitor = await api(`/api/v1/requests/${request.id}/search-monitor`);
        assert.equal(monitor.enabled, false);
        assert.equal(monitor.interval_seconds, 300);
        assert.equal(monitor.policy.format, "flac");
        assert.deepEqual(monitor.policy.preferred_groups, ["TEST"]);
        const detail = await api(`/api/v1/requests/${request.id}`);
        assert.equal(detail.items.length, 1);
        const files = await database.query(
          `SELECT path FROM "${schema}".media_files WHERE item_id=$1 AND available`,
          [detail.items[0].id],
        );
        assert.equal(files.rowCount, 1);
        assert(path.isAbsolute(files.rows[0].path));
        const imported = await realpath(files.rows[0].path);
        const relative = path.relative(await realpath(sectionFolder(root, "music")), imported);
        assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative));
        hash = createHash("sha256")
          .update(await readFile(imported))
          .digest("hex");
        assert.equal(hash, process.env.NNTP_TEST_SHA256);
        const queue = await database.query(
          `SELECT items FROM "${schema}".music_queues WHERE profile_id=(SELECT profile_id FROM "${schema}".requests WHERE id=$1)`,
          [request.id],
        );
        assert.deepEqual(queue.rows[0].items, [detail.items[0].id]);
        assert.equal(indexer.stats().grabs, 1);
        assert.deepEqual(indexer.stats().errors, []);
      }
      assert.equal((await sab({ mode: "queue" })).queue.slots.length, 0);
      await sab({ mode: "pause" });
      paused = true;
      const filename = `Foxytail-${flavor}.nzb`;
      const upload = path.resolve("data", schema, filename);
      await writeFile(upload, nzb());
      await command("push", upload, `/sdcard/Download/${filename}`);
      try {
        await instrument(id, "NzbUploadWorkflowTest", `Native upload ${flavor}`, [
          "-e",
          "nzbName",
          filename,
        ]);
      } finally {
        await command("shell", "rm", `/sdcard/Download/${filename}`);
        await rm(upload);
      }
      const uploaded = (await api("/api/v1/requests")).find(
        (request) => request.title === `Native upload ${flavor}`,
      );
      assert.equal(uploaded.status, "monitoring");
      assert.equal(uploaded.reason, "download_cancelled");
      const attempts = await database.query(
        `SELECT nzo_id,status FROM "${schema}".acquisitions WHERE request_id=$1`,
        [uploaded.id],
      );
      assert.equal(attempts.rowCount, 1);
      assert.equal(attempts.rows[0].status, "cancelled");
      owned.add(attempts.rows[0].nzo_id);
      await api(`/api/v1/requests/${uploaded.id}`, "PATCH", { status: "cancelled" });
      const paired = (
        await database.query(
          `SELECT id,administration FROM "${schema}".sessions WHERE device AND NOT revoked`,
        )
      ).rows.filter((session) => !existingDevices.has(session.id));
      assert.equal(paired.length, 1);
      assert.equal(paired[0].administration, true);
      await api("/api/v1/protected-libraries/unlock", "POST", { pin });
      const privateTitle = `Native private upload ${flavor}`;
      const sensitive = await api("/api/v1/requests", "POST", {
        title: privateTitle,
        kind: "adult",
        protected: true,
      });
      const privateFilename = `Foxytail-private-${flavor}.nzb`;
      const privateUpload = path.resolve("data", schema, privateFilename);
      await writeFile(privateUpload, nzb());
      await command("push", privateUpload, `/sdcard/Download/${privateFilename}`);
      try {
        await instrument(id, "PrivateNzbUploadWorkflowTest", privateTitle, [
          "-e",
          "nzbName",
          privateFilename,
          "-e",
          "pin",
          pin,
        ]);
      } finally {
        await command("shell", "rm", `/sdcard/Download/${privateFilename}`);
        await rm(privateUpload);
      }
      const privateAttempts = await database.query(
        `SELECT nzo_id,status FROM "${schema}".acquisitions WHERE request_id=$1`,
        [sensitive.id],
      );
      assert.equal(privateAttempts.rowCount, 1);
      assert.equal(privateAttempts.rows[0].status, "paused");
      const devices = await database.query(
        `SELECT unlocked_until FROM "${schema}".sessions WHERE device AND NOT revoked AND id=$1`,
        [paired[0].id],
      );
      assert.equal(devices.rowCount, 1);
      assert.equal(devices.rows[0].unlocked_until, null);
      owned.add(privateAttempts.rows[0].nzo_id);
      await api(`/api/v1/integrations/${downloader.id}/action`, "POST", {
        action: "cancel",
        nzo_id: privateAttempts.rows[0].nzo_id,
      });
      await api(`/api/v1/requests/${sensitive.id}`, "PATCH", { status: "cancelled" });
      assert.equal((await sab({ mode: "queue" })).queue.slots.length, 0);
      await sab({ mode: "resume" });
      paused = false;
      results.push({
        flavor,
        releaseReview: !uploadOnly,
        schedulePreferences: !uploadOnly,
        actualNntp: !uploadOnly,
        importedSha256: hash,
        confirmedImport: !uploadOnly,
        importedNativePlayback: !uploadOnly,
        documentPickerCancellation: true,
        documentUpload: true,
        realDownloaderControls: true,
        privatePickerRelock: true,
        explicitPrivateUpload: true,
        hiddenPrivateDownload: true,
      });
    } finally {
      if (integration)
        await database.query(`UPDATE "${schema}".integrations SET enabled=false WHERE id=$1`, [
          integration.id,
        ]);
      if (provider)
        await database.query(`UPDATE "${schema}".integrations SET enabled=false WHERE id=$1`, [
          provider.id,
        ]);
      await indexer.close();
    }
  }
  await writeFile(
    "test-results/native-acquisition.json",
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        scope: uploadOnly ? "uploads" : "full",
        trustedTls: true,
        administrationConsent: true,
        artifacts,
        results,
      },
      null,
      2,
    ) + "\n",
  );
  process.stdout.write(
    `Installed native ${uploadOnly ? "upload" : "acquisition"} verification passed.\n`,
  );
} finally {
  try {
    if (paused) await sab({ mode: "resume" });
    const acquisitions = await database.query(
      `SELECT nzo_id FROM "${schema}".acquisitions WHERE nzo_id IS NOT NULL`,
    );
    for (const { nzo_id } of acquisitions.rows) owned.add(nzo_id);
    for (const id of owned) {
      assert.match(id, /^[a-f0-9-]{36}$/);
      await sab({ mode: "queue", name: "delete", value: id, del_files: "0" });
      await sab({ mode: "history", name: "delete", value: id });
    }
  } finally {
    await close();
  }
}
