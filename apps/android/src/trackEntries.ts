import type { Item } from "@foxytail/contracts";
import type { MusicQueue } from "@foxytail/features";
import type { MenuEntry } from "./ActionMenu";
import Media from "./specs/NativeMedia";

export function trackEntries({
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
  addToPlaylist: (tracks: string[]) => void;
  openAlbum: ((release: string) => void) | null;
}): MenuEntry[] {
  const { busy } = queue.getSnapshot();
  const { releaseId } = track;
  const enqueue = (work: () => Promise<unknown>) =>
    void run(async () => {
      await work();
      await Media.syncMusicQueue();
    });
  return [
    { title: "Play", icon: "play", action: play },
    {
      title: "Play next",
      icon: "skipForward",
      disabled: busy,
      action: () => enqueue(() => queue.enqueueNext([track.id])),
    },
    {
      title: "Add to queue",
      icon: "plus",
      disabled: busy,
      action: () => enqueue(() => queue.enqueue([track.id])),
    },
    { title: "Add to playlist", icon: "music", action: () => addToPlaylist([track.id]) },
    ...(openAlbum && releaseId
      ? [{ title: "Go to album", icon: "library" as const, action: () => openAlbum(releaseId) }]
      : []),
  ];
}
