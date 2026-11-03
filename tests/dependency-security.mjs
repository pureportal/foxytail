import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { realpathSync } from "node:fs";
const nativeRequire = createRequire(
  realpathSync(new URL("../apps/android/node_modules/react-native/package.json", import.meta.url)),
);
const requireMetro = createRequire(
  nativeRequire.resolve("@react-native/community-cli-plugin/package.json"),
);
const requireFileMap = createRequire(
  createRequire(requireMetro.resolve("metro/package.json")).resolve("metro-file-map/package.json"),
);
const requireGlob = createRequire(requireFileMap.resolve("micromatch/package.json"));
const braces = requireGlob("braces");
test("glob patterns reject recursion before AST walkers execute", () => {
  const nested = "{".repeat(2000) + "a,b" + "}".repeat(2000);
  for (const operation of [braces, braces.parse, braces.expand, braces.compile])
    assert.throws(() => operation(nested), {
      name: "SyntaxError",
      message: "Pattern nesting exceeds the safe depth limit",
    });
  assert.deepEqual(braces.expand("media/{movies,music}/*"), ["media/movies/*", "media/music/*"]);
});
