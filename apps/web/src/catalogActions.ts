import type { ArtworkKind } from "@foxytail/contracts";
import { titleStateChoices, type StatefulTitle } from "@foxytail/features";
import type { MenuAction } from "./ContextMenu";

export type ArtworkTarget = { kind: ArtworkKind; id: string; title: string };

type Run = (work: () => Promise<void>) => Promise<void>;

type Common = {
  admin: boolean;
  run: Run;
  editArtwork?: () => void;
  editMetadata?: () => void;
};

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

function management({ admin, editArtwork, editMetadata }: Common): MenuAction[] {
  if (!admin) return [];
  const actions: MenuAction[] = [
    ...(editMetadata
      ? [{ label: "Edit metadata", icon: "edit", onSelect: editMetadata } as const]
      : []),
    ...(editArtwork
      ? [{ label: "Change artwork", icon: "image", onSelect: editArtwork } as const]
      : []),
  ];
  return actions.length ? ["separator", ...actions] : [];
}

export function stateActions(
  type: StatefulTitle["type"],
  run: Run,
  state: TitleState,
): MenuAction[] {
  return titleStateChoices(type, state).map((choice) => ({
    label: choice.label,
    icon: choice.kind === "favorite" ? "favorite" : choice.value ? "check" : "replay",
    onSelect: () =>
      void run(() =>
        choice.kind === "favorite"
          ? state.setFavorite(choice.value)
          : state.setWatched(choice.value),
      ),
  }));
}

function watchlistAction(run: Run, { watchlisted, setWatchlisted }: WatchlistState): MenuAction {
  return {
    label: watchlisted ? "Remove from watchlist" : "Add to watchlist",
    icon: "watchlist",
    onSelect: () => void run(() => setWatchlisted(!watchlisted)),
  };
}

export function movieActions(
  options: Common & {
    available: boolean;
    state: TitleState;
    watchlist: WatchlistState;
    play: () => void;
    open: () => void;
    deleteFiles?: () => void;
  },
): MenuAction[] {
  return [
    { label: "Play", icon: "play", disabled: !options.available, onSelect: options.play },
    { label: "Details", icon: "movies", onSelect: options.open },
    "separator",
    ...stateActions("movie", options.run, options.state),
    watchlistAction(options.run, options.watchlist),
    ...management(options),
    ...(options.admin && options.deleteFiles
      ? [
          "separator" as const,
          {
            label: "Delete files",
            icon: "trash",
            danger: true,
            onSelect: options.deleteFiles,
          } as const,
        ]
      : []),
  ];
}

export function seriesActions(
  options: Common & {
    available: boolean;
    state: TitleState;
    watchlist: WatchlistState;
    playNext: () => void;
    shuffle: () => void;
    open: () => void;
  },
): MenuAction[] {
  return [
    { label: "Play next", icon: "play", disabled: !options.available, onSelect: options.playNext },
    { label: "Shuffle", icon: "shuffle", disabled: !options.available, onSelect: options.shuffle },
    { label: "Episodes", icon: "series", onSelect: options.open },
    "separator",
    ...stateActions("series", options.run, options.state),
    watchlistAction(options.run, options.watchlist),
    ...management(options),
  ];
}

export function bookActions(
  options: Common & { state: TitleState; open: () => void },
): MenuAction[] {
  return [
    { label: "Details", icon: "book", onSelect: options.open },
    "separator",
    ...stateActions("book", options.run, options.state),
    ...management(options),
  ];
}
