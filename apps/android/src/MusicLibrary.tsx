import { Text } from "./ThemedText";
import { useState, useSyncExternalStore } from "react";
import { FlatList, ScrollView, View, Platform } from "react-native";
import {
  albumDuration,
  allMusic,
  creditNames,
  musicRoleLabels,
  releaseCredits,
  trackDuration,
  trackSeconds,
  type MusicBrowse,
  type MusicLibrary as Library,
  type MusicQueue,
} from "@foxytail/features";
import type { MusicTrack } from "@foxytail/contracts";
import { pageScroll, Button, Chip, ChipRow, IconButton, useStyles, Loading } from "./controls";
import { EmptyCatalog } from "./EmptyCatalog";
import { textStyles } from "./typography";
import { DownloadAction } from "./offline/DownloadAction";
import type { Api } from "@foxytail/sdk";
import {
  MediaHero,
  MediaPoster,
  usePosterColumns,
  usePosterWidth,
  type PosterAction,
} from "./MediaPoster";
import { KeptScreen } from "./KeptScreen";
import { MusicMetadataEditor } from "./MusicMetadataEditor";
import { useBack, type ReturnTo } from "./useBack";
import { usePullToRefresh } from "./usePullToRefresh";

const creditRoles = ["composer", "performer", "conductor", "producer"] as const;

function TrackCredits({ track, albumArtists }: { track: MusicTrack; albumArtists: string }) {
  const styles = useStyles();
  const performers = track.credits.filter((credit) => credit.role === "artist");
  const featured = performers.length > 0 && creditNames(performers) !== albumArtists;
  return (
    <>
      {featured && <Text style={styles.muted}>{creditNames(performers)}</Text>}
      {creditRoles.map((role) => {
        const credits = track.credits.filter((credit) => credit.role === role);
        return credits.length > 0 ? (
          <Text key={role} style={styles.muted}>
            {musicRoleLabels[role]}: {creditNames(credits)}
          </Text>
        ) : null;
      })}
    </>
  );
}

export function MusicLibrary({
  api,
  admin,
  model,
  run,
  play,
  queue,
  returnTo,
}: {
  api: Api;
  admin: boolean;
  model: Library;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
  returnTo?: ReturnTo & { release: string };
}) {
  const styles = useStyles();
  const grid = usePosterColumns("square");
  const shelfWidth = usePosterWidth("square");
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const albumActions = (release: string): PosterAction[] => [
    {
      title: "Play album",
      action: () =>
        void run(async () => {
          await play(await model.releaseItems(release));
        }),
    },
    {
      title: "Add to queue",
      action: () =>
        void run(async () => {
          await queue.enqueue(await model.releaseItems(release));
        }),
    },
  ];
  const back =
    returnTo && state.selected?.release.id === returnTo.release
      ? returnTo
      : { label: "Back to albums", action: () => model.closeRelease() };
  useBack(back.action, Boolean(state.selected));
  const [editor, setEditor] = useState<string | null>(null);
  const [listing, setListing] = useState(0);
  const browse = (change: Partial<MusicBrowse>) => void run(() => model.browse(change));
  const browseFromAlbum = (change: Partial<MusicBrowse>) => {
    setListing((current) => current + 1);
    browse({ ...allMusic, ...change });
  };
  const openArtist = (id: string) => {
    setListing((current) => current + 1);
    void run(() => model.openArtist(id));
  };
  const selected = state.selected?.release;
  const albumCredits = selected ? releaseCredits(selected.artists) : [];
  const pullRefresh = usePullToRefresh(run, () => model.refresh());
  const album = state.selected && selected && (
    <>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        {...pageScroll}
        key={state.selected.release.id}
        accessibilityLabel="Album tracks"
        data={state.tracks}
        keyExtractor={(track) => track.item.id}
        ListHeaderComponent={
          <View style={styles.form}>
            <Button title={back.label} action={back.action} />
            <MediaHero
              api={api}
              artwork={selected.artwork}
              title={selected.title}
              meta={[
                selected.edition,
                selected.catalogNumber,
                `${selected.trackCount} ${selected.trackCount === 1 ? "track" : "tracks"}`,
                !state.trackCursor ? albumDuration(state.tracks) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              shape="square"
            >
              {albumCredits.length > 0 && (
                <View style={styles.row}>
                  {albumCredits.map((credit) => (
                    <Button
                      key={credit.artistId}
                      title={credit.name}
                      icon="users"
                      disabled={state.loading}
                      action={() => openArtist(credit.artistId)}
                    />
                  ))}
                </View>
              )}
              {(selected.year || selected.label || selected.genres.length > 0) && (
                <View style={styles.row}>
                  {!!selected.year && (
                    <Button
                      title={String(selected.year)}
                      disabled={state.loading}
                      action={() => browseFromAlbum({ year: selected.year! })}
                    />
                  )}
                  {!!selected.label && (
                    <Button
                      title={selected.label}
                      disabled={state.loading}
                      action={() => browseFromAlbum({ label: selected.label! })}
                    />
                  )}
                  {selected.genres.map((genre) => (
                    <Button
                      key={genre}
                      title={genre}
                      disabled={state.loading}
                      action={() => browseFromAlbum({ genre })}
                    />
                  ))}
                </View>
              )}
              <View style={styles.row}>
                <Button
                  primary
                  preferredFocus
                  title="Play album"
                  disabled={state.loading}
                  action={() => void run(async () => play(await model.albumItems()))}
                />
                <DownloadAction
                  items={state.tracks
                    .filter((track) => track.item.available !== false)
                    .map((track) => track.item.id)}
                  title={state.selected.release.title}
                  label="Download album"
                  compact
                />
              </View>
            </MediaHero>
            {admin && (
              <Button title="Edit album" action={() => setEditor(state.selected!.release.id)} />
            )}
          </View>
        }
        renderItem={({ item: track }) => (
          <View style={styles.item}>
            {track.discNumber != null && state.selected!.discs.length > 1 && (
              <Text style={styles.text}>Disc {track.discNumber}</Text>
            )}
            <Text style={styles.text}>
              {track.positionLabel ? `${track.positionLabel} · ` : ""}
              {track.item.title}
              {trackDuration(trackSeconds(track.item))
                ? ` · ${trackDuration(trackSeconds(track.item))}`
                : ""}
            </Text>
            <TrackCredits track={track} albumArtists={creditNames(albumCredits)} />
            <Button
              title="Play track"
              disabled={state.loading}
              action={() => void run(() => play([track.item.id]))}
            />
          </View>
        )}
        ListFooterComponent={
          <View style={styles.form}>
            {state.trackCursor && (
              <Button
                title="More album tracks"
                disabled={state.loading}
                action={() => void run(() => model.moreTracks())}
              />
            )}
            {state.related.length > 0 && albumCredits[0] && (
              <>
                <Text accessibilityRole="header" style={styles.heading}>
                  More by {albumCredits[0].name}
                </Text>
                <ScrollView horizontal contentContainerStyle={{ gap: 12 }}>
                  {state.related.map((release) => (
                    <MediaPoster
                      key={release.id}
                      api={api}
                      icon="music"
                      artwork={release.artwork}
                      title={release.title}
                      meta={release.year ? String(release.year) : undefined}
                      shape="square"
                      width={shelfWidth}
                      open={() => void run(() => model.selectRelease(release.id))}
                      actions={() => albumActions(release.id)}
                    />
                  ))}
                </ScrollView>
              </>
            )}
          </View>
        }
      />
      {editor && admin && (
        <MusicMetadataEditor
          api={api}
          kind="release"
          id={editor}
          close={() => setEditor(null)}
          onChange={() => model.reloadMetadata()}
          onArtworkChange={async (artwork) => model.updateArtwork("release", editor, artwork)}
        />
      )}
    </>
  );
  const list = (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      refreshControl={pullRefresh}
      key={`albums-${grid.columns}`}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      {...grid.window}
      accessibilityLabel="Albums"
      data={state.releases}
      keyExtractor={(release) => release.id}
      ListHeaderComponent={
        <View style={styles.form}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text accessibilityRole="header" style={textStyles.section}>
              Albums
            </Text>
            <IconButton
              icon="refresh"
              label="Refresh music"
              disabled={state.loading}
              action={() => void run(() => model.refresh())}
            />
          </View>
          {(state.artist || state.genre || state.label || state.year !== null) && (
            <View style={styles.row}>
              {[
                state.artist
                  ? { key: "artist", title: state.artist.name, clear: { artist: null } }
                  : null,
                state.genre ? { key: "genre", title: state.genre, clear: { genre: "" } } : null,
                state.label ? { key: "label", title: state.label, clear: { label: "" } } : null,
                state.year !== null
                  ? { key: "year", title: String(state.year), clear: { year: null } }
                  : null,
              ]
                .filter((filter) => filter !== null)
                .map((filter) => (
                  <Button
                    key={filter.key}
                    title={filter.title}
                    label={`Remove ${filter.key} ${filter.title}`}
                    icon="close"
                    selected
                    disabled={state.loading}
                    action={() => browse(filter.clear)}
                  />
                ))}
            </View>
          )}
          {state.genres.length > 0 && (
            <ChipRow>
              {state.genres.map((genre) => {
                const pressed = genre.name.toLowerCase() === state.genre.toLowerCase();
                return (
                  <Chip
                    key={genre.name}
                    title={genre.name}
                    selected={pressed}
                    disabled={state.loading}
                    action={() => browse({ genre: pressed ? "" : genre.name })}
                  />
                );
              })}
            </ChipRow>
          )}
        </View>
      }
      renderItem={({ item: release }) => (
        <MediaPoster
          api={api}
          icon="music"
          artwork={release.artwork}
          title={release.title}
          meta={
            [
              state.artist ? null : creditNames(releaseCredits(release.artists)),
              release.edition,
              release.year,
            ]
              .filter(Boolean)
              .join(" · ") || undefined
          }
          shape="square"
          accessibilityLabel="Open album"
          columns={grid.columns}
          open={() => void run(() => model.selectRelease(release.id))}
          actions={() => albumActions(release.id)}
        />
      )}
      ListEmptyComponent={
        state.loading ? (
          <Loading label="Loading music" />
        ) : (
          <EmptyCatalog
            title={
              state.artist || state.genre || state.label || state.year !== null
                ? "No matching albums"
                : "No albums yet"
            }
          />
        )
      }
      ListFooterComponent={
        state.releaseCursor ? (
          <Button
            title="More albums"
            disabled={state.loading}
            action={() => void run(() => model.moreReleases())}
          />
        ) : undefined
      }
    />
  );
  return (
    <>
      <KeptScreen key={listing} active={!album}>
        {list}
      </KeptScreen>
      {album}
    </>
  );
}
