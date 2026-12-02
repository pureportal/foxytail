import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { poster } from "../fixtures/artwork-media.ts";
import { sectionFolder } from "../support/library-sections.ts";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavors = (process.env.NATIVE_ARTWORK_FLAVORS ?? "phone,tv").split(",");
assert(flavors.length && flavors.every((flavor) => ["phone", "tv"].includes(flavor)));
const editorOnly = process.env.NATIVE_ARTWORK_EDITOR_ONLY === "true";
assert.match(serial ?? "", /^emulator-\d+$/);
assert(process.env.ANDROID_HOME);
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
const command = async (args) =>
  (
    await execute(adb, ["-s", serial, ...args], {
      windowsHide: true,
      timeout: 240000,
      maxBuffer: 4 * 1024 * 1024,
    })
  ).stdout;
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
await command(["shell", "wm", "dismiss-keyguard"]);
const { close, origin, api, schema } = await import("./start.mjs");
const output = path.resolve("test-results", "native-artwork", schema);
await mkdir(output, { recursive: true });
const artifacts = {};
const results = [];
try {
  const music = (await api("/api/v1/libraries")).find((library) => library.name === "Music");
  assert(music);
  await poster(
    path.join(sectionFolder(path.resolve("data", schema, "native-music"), "music"), "cover.jpg"),
    "teal",
  );
  await api(`/api/v1/libraries/${music.id}/scan`, "POST");
  await api("/api/v1/integrations", "POST", {
    kind: "tmdb",
    name: "Native credits qualification",
    base_url: "https://api.themoviedb.org",
    secret: "unused-test-credential",
  });
  await api("/api/v1/integrations", "POST", {
    kind: "musicbrainz",
    name: "Cover art qualification",
    base_url: "https://musicbrainz.org",
    secret: "",
    options: { contact: "https://example.invalid/foxytail-integration-tests" },
  });
  let release;
  const deadline = Date.now() + 30000;
  while (!release?.artwork) {
    assert(Date.now() < deadline, "Native artwork fixture was not indexed");
    release = (await api(`/api/v1/music/releases?library_id=${music.id}`)).items[0];
    if (!release?.artwork) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const original = release.artwork.fingerprint;
  for (const flavor of flavors) {
    const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
    const apks = path.resolve("apps/android/android/app/build/outputs/apk");
    for (const file of [
      path.join(apks, flavor, "debug", `app-${flavor}-debug.apk`),
      path.join(apks, "androidTest", flavor, "debug", `app-${flavor}-debug-androidTest.apk`),
    ]) {
      artifacts[path.relative(process.cwd(), file).replaceAll(path.sep, "/")] = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
      await command(["install", "-r", file]);
    }
    assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
    for (const application of [id, `${id}.test`])
      assert.equal(
        (
          await command(["shell", "cmd", "package", "compile", "-m", "speed", "-f", application])
        ).trim(),
        "Success",
      );
    const cases = [
      ["hideAlbumArtwork", "none"],
      ["restorePersistedAlbumArtwork", "local"],
      ["persistedLocalArtworkAndCreditsCloseWithBack", "local"],
    ].filter(
      ([method]) => !editorOnly || method === "persistedLocalArtworkAndCreditsCloseWithBack",
    );
    for (const [method, mode] of cases) {
      const result = await command([
        "shell",
        "am",
        "instrument",
        "-w",
        "-r",
        "-e",
        "class",
        `net.foxytail.media.ArtworkControlsTest#${method}`,
        "-e",
        "serverUrl",
        origin.origin,
        `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
      ]);
      process.stdout.write(result);
      await writeFile(path.join(output, `${flavor}-${method}.log`), result);
      if (!/OK \(1 test\)/.test(result)) {
        try {
          await command([
            "pull",
            `/sdcard/Android/data/${id}/files`,
            path.join(output, `${flavor}-${method}-failure`),
          ]);
        } catch (error) {
          await writeFile(
            path.join(output, `${flavor}-${method}-diagnostic-error.log`),
            String(error),
          );
        }
      }
      assert.match(result, /OK \(1 test\)/);
      assert.doesNotMatch(
        result,
        /FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/,
      );
      const deadline = Date.now() + 30000;
      while (true) {
        const selection = await api(`/api/v1/artwork/release/${release.id}/selection`);
        if (
          selection.mode === mode &&
          (mode === "none"
            ? selection.artwork === null
            : selection.artwork?.fingerprint === original)
        )
          break;
        assert(
          Date.now() < deadline,
          `Native ${flavor} ${method} did not persist its artwork choice`,
        );
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      await command(["shell", "am", "force-stop", id]);
    }
    await command(["pull", `/sdcard/Android/data/${id}/files`, path.join(output, flavor)]);
    results.push({
      flavor,
      cases: cases.map(([method]) => method),
      persistedNoneAcrossRestart: !editorOnly,
      restoredLocalAcrossRestart: !editorOnly,
      creditsLogoAndAttribution: true,
      androidBackClosesBothModals: true,
      invalidProviderReferenceShowsRecoverableInlineError: true,
    });
  }
  await writeFile(
    path.join(output, "verification.json"),
    JSON.stringify({ recordedAt: new Date().toISOString(), schema, artifacts, results }, null, 2) +
      "\n",
  );
} finally {
  await close();
}
