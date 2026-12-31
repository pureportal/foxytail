import { titleStateChoices, type StatefulTitle } from "@foxytail/features";
import type { MenuEntry } from "./ActionMenu";

type Run = (work: () => Promise<void>) => Promise<void>;

export type TitleState = {
  favorite: boolean;
  watched: boolean | null;
  started: boolean;
  setFavorite: (favorite: boolean) => Promise<void>;
  setWatched: (watched: boolean) => Promise<void>;
};

export type WatchlistState = {
  watchlisted: boolean;
  setWatchlisted: (watchlisted: boolean) => Promise<void>;
};

type Common = {
  admin: boolean;
  run: Run;
  available: boolean;
  state: TitleState;
  watchlist: WatchlistState;
  open: () => void;
  editArtwork?: () => void;
};

function stateEntries(type: StatefulTitle["type"], run: Run, state: TitleState): MenuEntry[] {
  return titleStateChoices(type, state).map((choice) => ({
    title: choice.label,
    icon: choice.kind === "favorite" ? "favorite" : choice.value ? "check" : "replay",
    action: () =>
      void run(() =>
        choice.kind === "favorite"
          ? state.setFavorite(choice.value)
          : state.setWatched(choice.value),
      ),
  }));
}

function shared(type: "movie" | "series", options: Common): MenuEntry[] {
  const { run, state, watchlist } = options;
  return [
    ...stateEntries(type, run, state),
    {
      title: watchlist.watchlisted ? "Remove from watchlist" : "Add to watchlist",
      icon: "watchlist",
      action: () => void run(() => watchlist.setWatchlisted(!watchlist.watchlisted)),
    },
    ...(options.admin && options.editArtwork
      ? [
          {
            title: "Change artwork",
            icon: "palette" as const,
            action: options.editArtwork,
          },
        ]
      : []),
  ];
}

export function movieActions(
  options: Common & { play: () => void; deleteFiles?: () => void },
): MenuEntry[] {
  return [
    {
      title: "Play",
      icon: "play",
      disabled: !options.available,
      action: options.play,
    },
    { title: "Details", icon: "movies", action: options.open },
    ...shared("movie", options),
    ...(options.admin && options.deleteFiles
      ? [
          {
            title: "Delete files",
            icon: "trash" as const,
            destructive: true,
            action: options.deleteFiles,
          },
        ]
      : []),
  ];
}

export function bookActions(options: {
  run: Run;
  state: TitleState;
  open: () => void;
}): MenuEntry[] {
  const { run, state } = options;
  return [
    { title: "Details", icon: "book", action: options.open },
    ...stateEntries("book", run, state),
  ];
}

export function seriesActions(
  options: Common & { playNext: () => void; shuffle: () => void },
): MenuEntry[] {
  return [
    {
      title: "Play next",
      icon: "play",
      disabled: !options.available,
      action: options.playNext,
    },
    {
      title: "Shuffle",
      icon: "shuffle",
      disabled: !options.available,
      action: options.shuffle,
    },
    { title: "Episodes", icon: "series", action: options.open },
    ...shared("series", options),
  ];
}
