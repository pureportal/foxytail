const path = require("node:path");
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");
const workspaceRoot = path.resolve(__dirname, "../..");
const distribution = process.env.FOXYTAIL_DISTRIBUTION ?? "direct";
if (!["direct", "play"].includes(distribution)) {
  throw new Error("FOXYTAIL_DISTRIBUTION must be direct or play");
}
const defaults = getDefaultConfig(__dirname);
const youtubeModules = new Set(
  ["youtube.ts", "youtube-setup.ts"].map((file) =>
    path.join(workspaceRoot, "packages/features/src", file),
  ),
);
const playResolver =
  distribution === "play"
    ? {
        sourceExts: [
          ...defaults.resolver.sourceExts.map((extension) => `play.${extension}`),
          ...defaults.resolver.sourceExts,
        ],
        resolveRequest: (context, moduleName, platform) => {
          const resolution = context.resolveRequest(context, moduleName, platform);
          return resolution.type === "sourceFile" && youtubeModules.has(resolution.filePath)
            ? { type: "empty" }
            : resolution;
        },
      }
    : {};
module.exports = mergeConfig(defaults, {
  maxWorkers: 2,
  watchFolders: [workspaceRoot],
  resolver: {
    blockList: [
      /[/\\](?:\.git|\.machdoch|\.tools|target|data|test-results|playwright-report)[/\\]/,
    ],
    nodeModulesPaths: [
      path.join(__dirname, "node_modules"),
      path.join(workspaceRoot, "node_modules"),
    ],
    extraNodeModules: {
      react: path.join(__dirname, "node_modules/react"),
      "react-native": path.join(__dirname, "node_modules/react-native"),
    },
    ...playResolver,
  },
});
