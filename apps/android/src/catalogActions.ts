import { titleStateChoices, type StatefulTitle } from "@foxytail/features";
import type { PosterAction } from "./MediaPoster";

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

function stateEntries(type: StatefulTitle["type"], run: Run, state: TitleState): PosterAction[] {
  return titleStateChoices(type, state).map((choice) => ({
    title: choice.label,
    action: () =>
      void run(() =>
        choice.kind === "favorite"
          ? state.setFavorite(choice.value)
          : state.setWatched(choice.value),
      ),
  }));
}

function shared(type: "movie" | "series", options: Common): PosterAction[] {
  const { run, state, watchlist } = options;
  return [
    ...stateEntries(type, run, state),
    {
      title: watchlist.watchlisted ? "Remove from watchlist" : "Add to watchlist",
      action: () => void run(() => watchlist.setWatchlisted(!watchlist.watchlisted)),
    },
    ...(options.admin && options.editArtwork
      ? [{ title: "Change artwork", action: options.editArtwork }]
      : []),
  ];
}

export function movieActions(
  options: Common & { play: () => void; deleteFiles?: () => void },
): PosterAction[] {
  return [
    { title: "Play", disabled: !options.available, action: options.play },
    { title: "Details", action: options.open },
    ...shared("movie", options),
    ...(options.admin && options.deleteFiles
      ? [{ title: "Delete files", destructive: true, action: options.deleteFiles }]
      : []),
  ];
}

export function bookActions(options: {
  run: Run;
  state: TitleState;
  open: () => void;
}): PosterAction[] {
  const { run, state } = options;
  return [{ title: "Details", action: options.open }, ...stateEntries("book", run, state)];
}

export function seriesActions(
  options: Common & { playNext: () => void; shuffle: () => void },
): PosterAction[] {
  return [
    { title: "Play next", disabled: !options.available, action: options.playNext },
    { title: "Shuffle", disabled: !options.available, action: options.shuffle },
    { title: "Episodes", action: options.open },
    ...shared("series", options),
  ];
}
