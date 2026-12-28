import type { Item, ReceiverPlayback, RemoteCommand } from "@foxytail/contracts";
import { get_item, type Api } from "@foxytail/sdk";
import { seriesEpisode, type VideoQueueStart } from "@foxytail/features";

export type StartedSeries = Pick<VideoQueueStart, "order" | "orderId" | "shuffle"> & {
  seriesId: string;
};

type PlayerState = Omit<ReceiverPlayback, "title" | "subtitle" | "source"> & {
  queued: boolean;
  fileId: string | null;
  fingerprint: string | null;
  music: { items: string[]; position: number } | null;
};

export function playbackSource(
  player: PlayerState,
  item: Item,
  started: StartedSeries | null,
): RemoteCommand {
  if (player.music) return { type: "music", ...player.music };
  if (player.queued && item.seriesId && item.episodeId) {
    const same = started?.seriesId === item.seriesId ? started : null;
    return {
      type: "series",
      seriesId: item.seriesId,
      startEpisodeId: item.episodeId,
      order: same?.order ?? null,
      orderId: same?.orderId ?? null,
      shuffle: same?.shuffle ?? false,
    };
  }
  if (item.movieId)
    return {
      type: "movie",
      movieId: item.movieId,
      editionId: null,
      fileId: player.fileId,
      expectedFingerprint: player.fingerprint,
      resume: true,
      startPosition: null,
    };
  return { type: "item", itemId: item.id };
}

export function receiverPlayback(
  player: PlayerState,
  item: Item,
  started: StartedSeries | null,
): ReceiverPlayback {
  const { queued: _queued, fileId: _file, fingerprint: _fingerprint, music, ...playback } = player;
  const { series, episode } = seriesEpisode(item);
  const artist = typeof item.metadata.artist === "string" ? item.metadata.artist : null;
  return {
    ...playback,
    title: series ?? item.title,
    subtitle: series ? episode : music ? artist : null,
    source: playbackSource(player, item, started),
  };
}

export function readPlayback(
  api: Api,
  playerState: () => Promise<string>,
  started: () => StartedSeries | null,
) {
  let known: Item | null = null;
  return async () => {
    const player = JSON.parse(await playerState()) as PlayerState | null;
    if (!player) return null;
    if (known?.id !== player.itemId) known = await get_item(api, { id: player.itemId });
    return receiverPlayback(player, known, started());
  };
}
