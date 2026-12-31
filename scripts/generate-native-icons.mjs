import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { chromium } from "@playwright/test";

const web = createRequire(new URL("../apps/web/package.json", import.meta.url));
const { createElement } = web("react");
const { renderToStaticMarkup } = web("react-dom/server");
const lucide = web("lucide-react");

const icons = {
  home: "House",
  movies: "Clapperboard",
  series: "TvMinimalPlay",
  music: "Music2",
  book: "BookOpen",
  collections: "Layers",
  library: "LibraryBig",
  offline: "ArrowDownToLine",
  requests: "ClipboardList",
  download: "Download",
  settings: "SlidersHorizontal",
  search: "Search",
  palette: "Palette",
  lock: "Lock",
  unlock: "LockOpen",
  users: "Users",
  server: "Server",
  signOut: "LogOut",
  info: "Info",
  refresh: "RefreshCw",
  play: "Play",
  back: "ArrowLeft",
  close: "X",
  discover: "Compass",
  check: "Check",
  sort: "ArrowUpDown",
  heart: "Heart",
  favorite: "Star",
  favoriteFilled: "Star",
  watchlist: "Bookmark",
  watchlistFilled: "Bookmark",
  chevronRight: "ChevronRight",
  more: "LayoutGrid",
  devices: "MonitorSmartphone",
  sparkles: "Sparkles",
  key: "KeyRound",
  pause: "Pause",
  shuffle: "Shuffle",
  skipBack: "SkipBack",
  skipForward: "SkipForward",
  franchises: "GalleryHorizontalEnd",
  plus: "Plus",
  youtube: "SquarePlay",
  thumbsUp: "ThumbsUp",
  thumbsDown: "ThumbsDown",
  ellipsis: "Ellipsis",
  filter: "ListFilter",
  text: "Type",
  arrowUp: "ArrowUp",
  arrowDown: "ArrowDown",
  trash: "Trash2",
  edit: "Pencil",
  cast: "Cast",
  system: "Settings",
  microphone: "Mic",
  stop: "Square",
  lightbulb: "Lightbulb",
  history: "History",
  warning: "TriangleAlert",
  upload: "Upload",
  bell: "Bell",
  bellRing: "BellRing",
  calendar: "Calendar",
  replay: "RotateCcw",
  forward: "RotateCw",
  volume: "Volume2",
  repeat: "Repeat",
  repeatOne: "Repeat1",
  clock: "Clock",
  lyrics: "MicVocal",
};
const filled = new Set([
  "play",
  "pause",
  "skipBack",
  "skipForward",
  "stop",
  "favoriteFilled",
  "watchlistFilled",
]);
const size = 72;
const target = new URL("../apps/android/src/assets/icons/", import.meta.url);

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.setViewportSize({ width: size, height: size });
  await mkdir(target, { recursive: true });
  for (const [name, component] of Object.entries(icons)) {
    const drawing = lucide[component];
    if (!drawing) throw new Error(`Unknown Lucide icon: ${component}`);
    const svg = renderToStaticMarkup(
      createElement(drawing, {
        size,
        color: "#ffffff",
        strokeWidth: 1.75,
        fill: filled.has(name) ? "#ffffff" : "none",
      }),
    );
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`,
    );
    await writeFile(
      new URL(`${name}.png`, target),
      await page.screenshot({ omitBackground: true }),
    );
  }
} finally {
  await browser.close();
}
