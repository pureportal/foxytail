const drawings = {
  minimize: "M5 12h14",
  maximize: "M5 5h14v14H5z",
  restore: "M8 8V4h12v12h-4M4 8h12v12H4z",
  arrowUp: "m6 11 6-6 6 6M12 5v14",
  arrowDown: "m6 13 6 6 6-6M12 5v14",
  palette:
    "M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.2-3.6 1.6 1.6 0 0 1 1-2.9H17A4 4 0 0 0 21 10c0-4-4-7-9-7ZM7 9h.01M11 6.5h.01M16 8h.01M6.5 13.5h.01",
  library: "M4 4.5h5.5v15H4zM14 4.5h5.5v15H14zM6.75 8v8m10-8v8",
  movies:
    "M3.5 8h17v10.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V8Zm0 0V3.5h17V8M8 3.5l3 4.5m4-4.5 3 4.5M10 12l5 3-5 3z",
  series:
    "M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm3-4 4 4 4-4M8 11v5m4-5v5m4-5v5",
  music:
    "M9 17V5l11-2v12M9 9l11-2M9 17c0 1.7-1.6 3-3.5 3S2 19.1 2 17.8s1.6-2.8 3.5-2.8S9 15.9 9 17Zm11-2c0 1.7-1.6 3-3.5 3S13 17.1 13 15.8s1.6-2.8 3.5-2.8S20 13.9 20 15Z",
  collections:
    "M3.5 7.5V6a2 2 0 0 1 2-2h4l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5ZM8 12h8m-8 4h5",
  requests:
    "M14 3.5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9.5l-6-6Zm0 0v6h6M8 9h2m-2 4h4m3 1v5m-2.5-2.5h5",
  download: "M12 3.5v11m-4-4 4 4 4-4M4 15.5v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3",
  settings:
    "M4 7h3m6 0h7M4 17h7m6 0h3M13 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm4 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  server:
    "M5 3.5h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Zm0 9h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2ZM7 7.5h.01M7 16.5h.01M15 7.5h2m-2 9h2",
  signOut: "M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4m6-12 4 4-4 4M9 12h10",
  signIn: "M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M9 8l4 4-4 4M3 12h10",
  search: "M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Zm-2 4.5 6 6",
  discover: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm3.8-12.8-2.2 5.4-5.4 2.2 2.2-5.4 5.4-2.2Z",
  refresh: "M20 9a8 8 0 0 0-13.6-4L3 8m0-5v5h5m-4 7a8 8 0 0 0 13.6 4l3.4-3m0 5v-5h-5",
  plus: "M12 5v14M5 12h14",
  play: "M8 5.5v13l10-6.5-10-6.5Z",
  edit: "m4 15.5-.5 5 5-.5L20 8.5a2.1 2.1 0 0 0 0-3l-1.5-1.5a2.1 2.1 0 0 0-3 0L4 15.5Zm9-9 4.5 4.5M4 15.5l4.5 4.5",
  favorite: "m12 3.5 2.7 5.4 6 .9-4.3 4.2 1 5.9-5.4-2.8-5.4 2.8 1-5.9-4.3-4.2 6-.9L12 3.5Z",
  chevronDown: "m6 9 6 6 6-6",
  close: "m6 6 12 12M6 18 18 6",
  check: "m5 12 4 4L19 6",
  back: "m10 5-7 7 7 7M3 12h18",
  lock: "M7.5 10V7a4.5 4.5 0 0 1 9 0v3M6 10h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Zm6 4v2",
  filter: "M4 5.5h16l-6.2 7.3v5.4L10.2 20v-7.2L4 5.5Z",
  sort: "M7.5 4.5v15m0 0L4 16m3.5 3.5L11 16m5.5 3.5v-15m0 0L13 8m3.5-3.5L20 8",
  more: "M4.5 4.5h6v6h-6zm9 0h6v6h-6zm-9 9h6v6h-6zm9 0h6v6h-6z",
  pause: "M8 5v14M16 5v14",
  skipBack: "M18 6v12l-9-6 9-6ZM6 6v12",
  skipForward: "M6 6v12l9-6-9-6ZM18 6v12",
  replay: "M4 11a8 8 0 1 1 2.3 6.3M4 5v6h6",
  forward: "M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6",
  volume: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Zm11.5-1a5 5 0 0 1 0 7m2.5-10a9 9 0 0 1 0 13",
  volumeMuted: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Zm11.5 0 5 5m0-5-5 5",
  captions:
    "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm6 5.5a2.5 2.5 0 1 0 0 3m7-3a2.5 2.5 0 1 0 0 3",
  fullscreen: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  fullscreenExit: "M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5",
  pictureInPicture:
    "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm7 7h6v4.5h-6z",
  chapters: "M4 6h.01M4 12h.01M4 18h.01M8.5 6H20M8.5 12H20M8.5 18H20",
  chevronUp: "m6 15 6-6 6 6",
  warning: "M12 4 2.5 20h19L12 4Zm0 6v5m0 2.5h.01",
  chevronRight: "m9 6 6 6-6 6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8.5a7 7 0 0 1 14 0",
  users:
    "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9a6 6 0 0 1 12 0m.5-15.7a3.5 3.5 0 0 1 0 6.4m2 3.8A6 6 0 0 1 21 20",
  devices:
    "M4 5h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm2.5 14h6M9.5 15v4M19 9h1.5a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H19a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z",
  disk: "M3 13h18M3 13l2.6-7.6A2 2 0 0 1 7.5 4h9a2 2 0 0 1 1.9 1.4L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm4 3.5h.01m3.5 0h.01",
  tag: "M3.5 4.5v7.3l8.7 8.7 8.3-8.3-8.7-8.7H4.5a1 1 0 0 0-1 1ZM8 8h.01",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v5.5M12 7.5h.01",
  text: "M4 7V4.5h16V7M12 4.5v15m-3.5 0h7",
  trash: "M4 7h16M9.5 7V4.5h5V7m-8 0 1 12.5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1l1-12.5M10 11v6m4-6v6",
} as const;

export type IconName = keyof typeof drawings;

export function Icon({ name, filled = false }: { name: IconName; filled?: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      className="app-icon"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={drawings[name]} />
    </svg>
  );
}
