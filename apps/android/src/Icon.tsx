import { Image } from "react-native";

const drawings = {
  home: require("./assets/icons/home.png"),
  movies: require("./assets/icons/movies.png"),
  series: require("./assets/icons/series.png"),
  music: require("./assets/icons/music.png"),
  book: require("./assets/icons/book.png"),
  collections: require("./assets/icons/collections.png"),
  library: require("./assets/icons/library.png"),
  franchises: require("./assets/icons/franchises.png"),
  plus: require("./assets/icons/plus.png"),
  youtube: require("./assets/icons/youtube.png"),
  thumbsUp: require("./assets/icons/thumbsUp.png"),
  thumbsDown: require("./assets/icons/thumbsDown.png"),
  offline: require("./assets/icons/offline.png"),
  requests: require("./assets/icons/requests.png"),
  download: require("./assets/icons/download.png"),
  settings: require("./assets/icons/settings.png"),
  search: require("./assets/icons/search.png"),
  palette: require("./assets/icons/palette.png"),
  lock: require("./assets/icons/lock.png"),
  unlock: require("./assets/icons/unlock.png"),
  users: require("./assets/icons/users.png"),
  server: require("./assets/icons/server.png"),
  signOut: require("./assets/icons/signOut.png"),
  info: require("./assets/icons/info.png"),
  refresh: require("./assets/icons/refresh.png"),
  play: require("./assets/icons/play.png"),
  back: require("./assets/icons/back.png"),
  close: require("./assets/icons/close.png"),
  discover: require("./assets/icons/discover.png"),
  check: require("./assets/icons/check.png"),
  sort: require("./assets/icons/sort.png"),
  heart: require("./assets/icons/heart.png"),
  favorite: require("./assets/icons/favorite.png"),
  favoriteFilled: require("./assets/icons/favoriteFilled.png"),
  watchlist: require("./assets/icons/watchlist.png"),
  watchlistFilled: require("./assets/icons/watchlistFilled.png"),
  chevronLeft: require("./assets/icons/chevronLeft.png"),
  chevronRight: require("./assets/icons/chevronRight.png"),
  more: require("./assets/icons/more.png"),
  ellipsis: require("./assets/icons/ellipsis.png"),
  devices: require("./assets/icons/devices.png"),
  sparkles: require("./assets/icons/sparkles.png"),
  key: require("./assets/icons/key.png"),
  lightbulb: require("./assets/icons/lightbulb.png"),
  pause: require("./assets/icons/pause.png"),
  shuffle: require("./assets/icons/shuffle.png"),
  skipBack: require("./assets/icons/skipBack.png"),
  skipForward: require("./assets/icons/skipForward.png"),
  filter: require("./assets/icons/filter.png"),
  text: require("./assets/icons/text.png"),
  arrowUp: require("./assets/icons/arrowUp.png"),
  arrowDown: require("./assets/icons/arrowDown.png"),
  trash: require("./assets/icons/trash.png"),
  edit: require("./assets/icons/edit.png"),
  cast: require("./assets/icons/cast.png"),
  system: require("./assets/icons/system.png"),
  microphone: require("./assets/icons/microphone.png"),
  stop: require("./assets/icons/stop.png"),
  history: require("./assets/icons/history.png"),
  warning: require("./assets/icons/warning.png"),
  upload: require("./assets/icons/upload.png"),
  bell: require("./assets/icons/bell.png"),
  bellRing: require("./assets/icons/bellRing.png"),
  calendar: require("./assets/icons/calendar.png"),
  replay: require("./assets/icons/replay.png"),
  forward: require("./assets/icons/forward.png"),
  volume: require("./assets/icons/volume.png"),
  repeat: require("./assets/icons/repeat.png"),
  repeatOne: require("./assets/icons/repeatOne.png"),
  clock: require("./assets/icons/clock.png"),
  lyrics: require("./assets/icons/lyrics.png"),
} as const;

export type IconName = keyof typeof drawings;

export function Icon({ name, color, size = 20 }: { name: IconName; color: string; size?: number }) {
  return (
    <Image
      accessible={false}
      source={drawings[name]}
      resizeMode="contain"
      style={{ width: size, height: size, tintColor: color }}
    />
  );
}
