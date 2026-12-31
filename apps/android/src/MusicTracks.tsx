import { useSyncExternalStore } from "react";
import { FlatList, Platform } from "react-native";
import { trackByline, type MusicQueue, type Playlists } from "@foxytail/features";
import { useAddToPlaylist } from "./AddToPlaylist";
import { IconButton, LoadFailed, Loading, pageScroll } from "./controls";
import { EmptyCatalog } from "./EmptyCatalog";
import { MusicTrackRow } from "./MusicTrackRow";
import { trackEntries } from "./trackEntries";
import { useEndlessList } from "./useEndlessList";
import { usePullToRefresh } from "./usePullToRefresh";

export function MusicTracks({
  model,
  run,
  play,
  queue,
  openAlbum,
}: {
  model: Playlists;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
  openAlbum: (release: string) => void;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const queueState = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const addToPlaylist = useAddToPlaylist();
  const pullRefresh = usePullToRefresh(run, () => model.refresh());
  const endless = useEndlessList(
    Boolean(state.nextCursor),
    state.trackLoading,
    () => void run(() => model.moreTracks()),
  );
  const playlist = state.selected?.kind === "manual" ? state.selected : null;
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      refreshControl={pullRefresh}
      {...endless}
      accessibilityLabel="Tracks"
      data={state.tracks}
      keyExtractor={(track) => track.id}
      ListEmptyComponent={
        state.trackLoading ? (
          <Loading />
        ) : state.trackFailed ? (
          <LoadFailed retry={() => void run(() => model.refresh())} />
        ) : (
          <EmptyCatalog title="No tracks yet" />
        )
      }
      renderItem={({ item: track }) => (
        <MusicTrackRow
          title={track.title}
          detail={trackByline(track)}
          disabled={queueState.busy}
          play={() => void run(() => play([track.id]))}
          entries={() =>
            trackEntries({
              track,
              queue,
              run,
              play: () => void run(() => play([track.id])),
              addToPlaylist,
              openAlbum,
            })
          }
        >
          {playlist && (
            <IconButton
              icon={playlist.items.some((item) => item.id === track.id) ? "check" : "plus"}
              label={`Add ${track.title} to ${playlist.name}`}
              disabled={
                state.busy || state.loading || playlist.items.some((item) => item.id === track.id)
              }
              action={() => void run(() => model.add(track.id))}
            />
          )}
        </MusicTrackRow>
      )}
    />
  );
}
