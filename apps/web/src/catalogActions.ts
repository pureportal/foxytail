import type { Api } from "@foxytail/sdk";
import type { ArtworkKind } from "@foxytail/contracts";
import type { MenuAction } from "./ContextMenu";
import { notify } from "./Toasts";

export type ArtworkTarget = { kind: ArtworkKind; id: string; title: string };

type Common = {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  libraryId: string;
  manage: (page: string) => void;
  editArtwork: () => void;
};

function management({ api, admin, run, libraryId, manage, editArtwork }: Common): MenuAction[] {
  if (!admin) return [];
  return [
    "separator",
    { label: "Change artwork", icon: "edit", onSelect: editArtwork },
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

function watchlist(api: Api, run: Common["run"], type: "movie" | "series", id: string): MenuAction {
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
  options: Common & { id: string; available: boolean; play: () => void; open: () => void },
): MenuAction[] {
  return [
    { label: "Play", icon: "play", disabled: !options.available, onSelect: options.play },
    { label: "Details", icon: "movies", onSelect: options.open },
    watchlist(options.api, options.run, "movie", options.id),
    ...management(options),
  ];
}

export function seriesActions(
  options: Common & { id: string; available: boolean; playNext: () => void; open: () => void },
): MenuAction[] {
  return [
    { label: "Play next", icon: "play", disabled: !options.available, onSelect: options.playNext },
    { label: "Episodes", icon: "series", onSelect: options.open },
    watchlist(options.api, options.run, "series", options.id),
    ...management(options),
  ];
}
