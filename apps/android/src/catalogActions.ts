import { ToastAndroid } from "react-native";
import type { Api } from "@foxytail/sdk";
import { titleStateChoices } from "@foxytail/features";
import type { PosterAction } from "./MediaPoster";

type Run = (work: () => Promise<void>) => Promise<void>;

export type TitleState = {
  favorite: boolean;
  watched: boolean | null;
  started: boolean;
  setFavorite: (favorite: boolean) => Promise<void>;
  setWatched: (watched: boolean) => Promise<void>;
};

type Common = {
  api: Api;
  admin: boolean;
  run: Run;
  id: string;
  libraryId: string;
  available: boolean;
  state: TitleState;
  open: () => void;
  editArtwork: () => void;
  manageLibraries: () => void;
};

function shared(type: "movie" | "series", options: Common): PosterAction[] {
  const { api, admin, run, state } = options;
  return [
    ...titleStateChoices(type, state).map((choice) => ({
      title: choice.label,
      action: () =>
        void run(() =>
          choice.kind === "favorite"
            ? state.setFavorite(choice.value)
            : state.setWatched(choice.value),
        ),
    })),
    {
      title: "Add to watchlist",
      action: () =>
        void run(async () => {
          await api.request("/api/v1/watchlist", "PUT", {
            target: { type, id: options.id },
            saved: true,
          });
          ToastAndroid.show("Added to watchlist", ToastAndroid.SHORT);
        }),
    },
    ...(admin
      ? [
          { title: "Change artwork", action: options.editArtwork },
          {
            title: "Scan library",
            action: () =>
              void run(async () => {
                await api.request(`/api/v1/libraries/${options.libraryId}/scan`, "POST");
                ToastAndroid.show("Library scan started", ToastAndroid.SHORT);
              }),
          },
          { title: "Library settings", action: options.manageLibraries },
        ]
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
      ? [{ title: "Delete files", action: options.deleteFiles }]
      : []),
  ];
}

export function seriesActions(options: Common & { playNext: () => void }): PosterAction[] {
  return [
    {
      title: "Play next",
      disabled: !options.available,
      action: options.playNext,
    },
    { title: "Episodes", action: options.open },
    ...shared("series", options),
  ];
}
