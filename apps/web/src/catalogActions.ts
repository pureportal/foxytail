import type { Api } from "@foxytail/sdk";
import type { ArtworkKind } from "@foxytail/contracts";
import { titleStateChoices, type StatefulTitle } from "@foxytail/features";
import type { MenuAction } from "./ContextMenu";
import { notify } from "./Toasts";

export type ArtworkTarget = { kind: ArtworkKind; id: string; title: string };

type Run = (work: () => Promise<void>) => Promise<void>;

type Common = {
  api: Api;
  admin: boolean;
  run: Run;
  libraryId: string;
  manage: (page: string) => void;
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

function management({
  api,
  admin,
  run,
  libraryId,
  manage,
  editArtwork,
  editMetadata,
}: Common): MenuAction[] {
  if (!admin) return [];
  return [
    "separator",
    ...(editMetadata
      ? [{ label: "Edit metadata", icon: "edit", onSelect: editMetadata } as const]
      : []),
    ...(editArtwork
      ? [{ label: "Change artwork", icon: "edit", onSelect: editArtwork } as const]
      : []),
    {
      label: "Scan library",
      icon: "refresh",
      onSelect: () =>
        void run(async () => {
          await api.request(`/api/v1/libraries/${libraryId}/scan`, "POST");
          notify("Library scan started");
        }),
    },
    { label: "Library settings", icon: "library", onSelect: () => manage("libraries") },
  ];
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

function watchlist(api: Api, run: Run, type: "movie" | "series", id: string): MenuAction {
  return {
    label: "Add to watchlist",
    icon: "plus",
    onSelect: () =>
      void run(async () => {
        await api.request("/api/v1/watchlist", "PUT", { target: { type, id }, saved: true });
        notify("Added to watchlist");
      }),
  };
}

export function movieActions(
  options: Common & {
    id: string;
    available: boolean;
    state: TitleState;
    play: () => void;
    open: () => void;
    deleteFiles?: () => void;
  },
): MenuAction[] {
  return [
    { label: "Play", icon: "play", disabled: !options.available, onSelect: options.play },
    { label: "Details", icon: "movies", onSelect: options.open },
    ...stateActions("movie", options.run, options.state),
    watchlist(options.api, options.run, "movie", options.id),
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
    id: string;
    available: boolean;
    state: TitleState;
    playNext: () => void;
    open: () => void;
  },
): MenuAction[] {
  return [
    { label: "Play next", icon: "play", disabled: !options.available, onSelect: options.playNext },
    { label: "Episodes", icon: "series", onSelect: options.open },
    ...stateActions("series", options.run, options.state),
    watchlist(options.api, options.run, "series", options.id),
    ...management(options),
  ];
}

export function bookActions(
  options: Common & { state: TitleState; open: () => void },
): MenuAction[] {
  return [
    { label: "Details", icon: "book", onSelect: options.open },
    ...stateActions("book", options.run, options.state),
    ...management(options),
  ];
}

export function albumActions(options: Common & { open: () => void }): MenuAction[] {
  return [{ label: "Album", icon: "music", onSelect: options.open }, ...management(options)];
}
