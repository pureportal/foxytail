import { Text } from "./ThemedText";
import { useState, useSyncExternalStore } from "react";
import { FlatList, View } from "react-native";
import type { MusicLibrary as Library } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import { DownloadAction } from "./offline/DownloadAction";
import type { Api } from "@foxytail/sdk";
import { MediaHero, MediaPoster, usePosterColumns } from "./MediaPoster";
import { ArtworkEditor } from "./ArtworkEditor";
import { MusicMetadataEditor } from "./MusicMetadataEditor";
import { useBack, type ReturnTo } from "./useBack";

export function MusicLibrary({
  api,
  admin,
  model,
  run,
  play,
  returnTo,
}: {
  api: Api;
  admin: boolean;
  model: Library;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position?: number) => Promise<void>;
  returnTo?: ReturnTo & { release: string };
}) {
  const styles = useStyles();
  const grid = usePosterColumns("square");
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const back =
    returnTo && state.selected?.release.id === returnTo.release
      ? returnTo
      : { label: "Back to albums", action: () => model.closeRelease() };
  useBack(back.action, Boolean(state.selected));
  const [editor, setEditor] = useState<string | null>(null);
  if (state.selected)
    return (
      <>
        <FlatList
          key={state.selected.release.id}
          accessibilityLabel="Album tracks"
          data={state.tracks}
          keyExtractor={(track) => track.item.id}
          ListHeaderComponent={
            <View style={styles.form}>
              <Button title={back.label} action={back.action} />
              <MediaHero
                api={api}
                artwork={state.selected.release.artwork}
                title={state.selected.release.title}
                shape="square"
              >
                {!!state.selected.release.edition && (
                  <Text style={styles.text}>{state.selected.release.edition}</Text>
                )}
                <Button
                  primary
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
                />
              </MediaHero>
              {admin && (
                <Button title="Edit album" action={() => setEditor(state.selected!.release.id)} />
              )}
              {admin && (
                <ArtworkEditor
                  api={api}
                  kind="release"
                  id={state.selected.release.id}
                  title={state.selected.release.title}
                  run={run}
                  onChange={async (artwork) =>
                    model.updateArtwork("release", state.selected!.release.id, artwork)
                  }
                />
              )}
            </View>
          }
          renderItem={({ item: track }) => (
            <View style={styles.item}>
              {track.disc_number != null && state.selected!.discs.length > 1 && (
                <Text style={styles.text}>Disc {track.disc_number}</Text>
              )}
              <Text style={styles.text}>
                {track.position_label ? `${track.position_label} · ` : ""}
                {track.item.title}
              </Text>
              {track.credits.map((credit) => (
                <Text key={`${credit.role}:${credit.position}`} style={styles.text}>
                  {credit.role !== "artist" && `${credit.role.replaceAll("_", " ")}: `}
                  {credit.name}
                  {credit.joinphrase}
                </Text>
              ))}
              <Button
                title="Play track"
                disabled={state.loading}
                action={() => void run(() => play([track.item.id]))}
              />
            </View>
          )}
          ListFooterComponent={
            state.trackCursor ? (
              <Button
                title="More album tracks"
                disabled={state.loading}
                action={() => void run(() => model.moreTracks())}
              />
            ) : undefined
          }
        />
        {editor && admin && (
          <MusicMetadataEditor
            api={api}
            kind="release"
            id={editor}
            close={() => setEditor(null)}
            onChange={() => model.reloadMetadata()}
          />
        )}
      </>
    );
  return (
    <FlatList
      key={`albums-${grid.columns}`}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      {...grid.window}
      accessibilityLabel="Albums"
      data={state.releases}
      keyExtractor={(release) => release.id}
      ListHeaderComponent={
        <View style={styles.form}>
          <Button
            title="Refresh music"
            disabled={state.loading}
            action={() => void run(() => model.refresh())}
          />
          {state.artist && (
            <Button
              title="All artists"
              disabled={state.loading}
              action={() => void run(() => model.selectArtist(null))}
            />
          )}
        </View>
      }
      renderItem={({ item: release }) => (
        <MediaPoster
          api={api}
          artwork={release.artwork}
          title={release.title}
          meta={release.edition ?? undefined}
          shape="square"
          accessibilityLabel="Open album"
          columns={grid.columns}
          disabled={state.loading}
          open={() => void run(() => model.selectRelease(release.id))}
        />
      )}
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
}
