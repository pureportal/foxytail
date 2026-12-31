import type { Item } from "@foxytail/contracts";
import type { MusicQueue } from "@foxytail/features";
import type { AddToPlaylist } from "./AddToPlaylist";
import type { MenuAction } from "./ContextMenu";

export function trackActions({
  track,
  queue,
  run,
  play,
  addToPlaylist,
  openAlbum,
}: {
  track: Item;
  queue: MusicQueue;
  run: (work: () => Promise<void>) => Promise<void>;
  play: () => void;
  addToPlaylist: AddToPlaylist;
  openAlbum: (release: string) => void;
}): MenuAction[] {
  const { busy, loaded } = queue.getSnapshot();
  const { releaseId } = track;
  return [
    { label: "Play", icon: "play", disabled: busy, onSelect: play },
    {
      label: "Play next",
      icon: "skipForward",
      disabled: busy || !loaded,
      onSelect: () =>
        void run(async () => {
          await queue.enqueueNext([track.id]);
        }),
    },
    {
      label: "Add to queue",
      icon: "plus",
      disabled: busy || !loaded,
      onSelect: () =>
        void run(async () => {
          await queue.enqueue([track.id]);
        }),
    },
    { label: "Add to playlist", icon: "music", onSelect: () => addToPlaylist([track.id]) },
    ...(releaseId
      ? [{ label: "Go to album", icon: "disk" as const, onSelect: () => openAlbum(releaseId) }]
      : []),
  ];
}
