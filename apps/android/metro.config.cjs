const path = require("node:path");
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");
const workspaceRoot = path.resolve(__dirname, "../..");
module.exports = mergeConfig(getDefaultConfig(__dirname), {
  maxWorkers: 2,
  watchFolders: [workspaceRoot],
  resolver: {
    blockList: [/[/\\](?:\.git|\.machdoch|\.tools|target|data|test-results|playwright-report)[/\\]/],
    nodeModulesPaths: [path.join(__dirname, "node_modules"), path.join(workspaceRoot, "node_modules")],
    extraNodeModules: {
      react: path.join(__dirname, "node_modules/react"),
      "react-native": path.join(__dirname, "node_modules/react-native"),
    },
  },
});
