import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { MediaHero, MediaPoster, usePosterColumns } from "./MediaPoster";
import { LibraryChips } from "./LibraryChips";

const seriesKinds = ["series", "anime"] as const;
import { ArtworkEditor } from "./ArtworkEditor";
import type { Item, TelevisionReviewPage } from "@foxytail/contracts";
import { TelevisionLibrary, seriesOverview, type VideoQueue } from "@foxytail/features";
import { Button, IconButton, Input, SearchField, useStyles } from "./controls";
import { DownloadAction } from "./offline/DownloadAction";
import { TelevisionEditor } from "./TelevisionEditor";

export function Television({
  api,
  admin,
  run,
  play,
  queue,
  playNext,
  initialSeries,
}: {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => Promise<void>;
  queue: VideoQueue;
  playNext: (series?: string) => Promise<void>;
  initialSeries?: string | null;
}) {
  const styles = useStyles();
  const grid = usePosterColumns();
  const model = useMemo(() => new TelevisionLibrary(api, admin), [api, admin]);
  const [editingCatalog, setEditingCatalog] = useState(false);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const playback = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [query, setQuery] = useState("");
  const [filesOpen, setFilesOpen] = useState(false);
  const [review, setReview] = useState<TelevisionReviewPage["items"][number] | null>(null);
  const [series, setSeries] = useState("");
  const [title, setTitle] = useState("");
  const [season, setSeason] = useState("");
  const [episodes, setEpisodes] = useState("");
  const [absolute, setAbsolute] = useState("");
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      await model.refresh();
      if (!disposed && initialSeries) await model.select(initialSeries);
    });
    return () => {
      disposed = true;
      model.clear();
    };
  }, [model, run, initialSeries]);
  useEffect(() => {
    const selected = model.getSnapshot();
    if (selected.selected && playback.queue?.series?.id === selected.selected.series.id)
      void run(() => model.filter(selected.order, selected.season));
  }, [
    model,
    playback.queue?.id,
    playback.queue?.position,
    playback.queue?.status === "complete",
    run,
  ]);
  if (state.selected && editingCatalog)
    return <TelevisionEditor model={model} run={run} close={() => setEditingCatalog(false)} />;
  if (state.selected)
    return (
      <FlatList
        data={state.episodes}
        keyExtractor={(episode) => episode.occurrence_id}
        ListHeaderComponent={
          <>
            <View style={styles.row}>
              <Button icon="back" title="Back to series" action={() => model.close()} />
            </View>
            <MediaHero
              api={api}
              artwork={state.selected.series.artwork}
              title={state.selected.series.title}
              meta={state.selected.series.genres.slice(0, 3).join(" · ") || undefined}
              overview={seriesOverview(state.selected.metadata) || undefined}
            >
              <Button
                primary
                icon="play"
                title="Play next"
                disabled={state.loading || playback.busy}
                action={() => void run(() => playNext(state.selected!.series.id))}
              />
            </MediaHero>
            {admin && (
              <ArtworkEditor
                api={api}
                kind="series"
                id={state.selected.series.id}
                title={state.selected.series.title}
                run={run}
                onChange={async (artwork) =>
                  model.updateArtwork(state.selected!.series.id, artwork)
                }
              />
            )}
            {playback.queue?.series?.id === state.selected.series.id && (
              <>
                {playback.queue.status !== "complete" && (
                  <Button
                    title="Resume queue"
                    disabled={playback.busy || playback.queue.status === "blocked"}
                    action={() => void run(() => playNext())}
                  />
                )}
                {playback.queue.status === "complete" && <Text>Queue finished.</Text>}
                {playback.queue.reason === "episode_unavailable" && (
                  <Text>
                    Episode{" "}
                    {playback.queue.current?.number ?? playback.queue.current?.absolute_number} is
                    unavailable.
                  </Text>
                )}
                {playback.queue.reason === "order_changed" && (
                  <Text>The episode order changed. Play next to rebuild the queue.</Text>
                )}
                {playback.queue.reason === "library_unavailable" && (
                  <Text>The library is unavailable. Check its folder and scan it again.</Text>
                )}
              </>
            )}
            <View style={styles.row}>
              {(["aired", "absolute"] as const).map((order) => (
                <Button
                  key={order}
                  title={order === "aired" ? "Season order" : "Absolute order"}
                  selected={state.order === order}
                  disabled={state.loading}
                  action={() => void run(() => model.filter(order, null))}
                />
              ))}
              {state.orders.map((order) => (
                <Button
                  key={order.id}
                  title={order.name}
                  selected={state.order === order.id}
                  disabled={state.loading}
                  action={() => void run(() => model.filter(order.id, null))}
                />
              ))}
            </View>
            {admin && (
              <Button
                title="Edit series catalog"
                disabled={state.loading}
                action={() => setEditingCatalog(true)}
              />
            )}
            <View style={styles.row}>
              <Button
                title="All seasons"
                selected={state.season == null}
                disabled={state.loading}
                action={() => void run(() => model.filter(state.order, null))}
              />
              {state.selected.seasons.map((season) => (
                <Button
                  key={season.id}
                  title={season.number === 0 ? "Specials" : `Season ${season.number}`}
                  selected={state.season === season.number}
                  disabled={state.loading}
                  action={() => void run(() => model.filter(state.order, season.number))}
                />
              ))}
            </View>
          </>
        }
        renderItem={({ item: episode }) => (
          <View style={styles.item}>
            <Text style={styles.muted}>
              {state.order === "absolute"
                ? `Episode ${episode.display_number}`
                : `${episode.display_season === 0 ? "Special" : episode.display_season == null ? "" : `S${episode.display_season}`} E${episode.display_number}`}
            </Text>
            {(episode.display_title || episode.title) && (
              <Text style={styles.section}>{episode.display_title ?? episode.title}</Text>
            )}
            {episode.air_date && <Text style={styles.muted}>{episode.air_date}</Text>}
            {episode.watched && <Text style={styles.text}>Watched</Text>}
            {!episode.available && <Text style={styles.text}>Unavailable</Text>}
            {episode.versions.map((item) => (
              <View key={item.id}>
                <Text style={styles.text}>{item.title}</Text>
                <Button title="Play" action={() => void run(() => play(item))} />
                {!item.protected && item.available !== false && (
                  <DownloadAction
                    items={[item.id]}
                    title={episode.display_title ?? episode.title ?? item.title}
                  />
                )}
              </View>
            ))}
            <Button
              title={episode.watched ? "Mark unwatched" : "Mark watched"}
              disabled={state.loading || !episode.versions.length}
              action={() => void run(() => model.watched(episode.id, !episode.watched))}
            />
          </View>
        )}
        ListFooterComponent={
          state.episodeCursor ? (
            <Button
              title="More episodes"
              disabled={state.loading}
              action={() => void run(() => model.moreEpisodes())}
            />
          ) : undefined
        }
      />
    );
  return (
    <FlatList
      key={grid.columns}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      data={filesOpen ? [] : state.series}
      keyExtractor={(series) => series.id}
      onEndReachedThreshold={1.5}
      onEndReached={() => {
        if (!filesOpen && state.seriesCursor && !state.loading) void run(() => model.moreSeries());
      }}
      ListHeaderComponent={
        filesOpen ? (
          <Button title="Back to series" action={() => setFilesOpen(false)} />
        ) : (
          <>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <Text accessibilityRole="header" style={[styles.heading, { marginTop: 4 }]}>
                Series
              </Text>
              {admin && (
                <Button
                  title="Unmatched files"
                  disabled={state.loading}
                  action={() => {
                    setFilesOpen(true);
                    void run(() => model.reviews());
                  }}
                />
              )}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <SearchField
                style={{ flex: 1, maxWidth: 420 }}
                accessibilityLabel="Search series"
                placeholder="Search series"
                value={query}
                onChangeText={setQuery}
                maxLength={200}
                returnKeyType="search"
                onSubmitEditing={() => void run(() => model.refresh(query))}
              />
              <IconButton
                icon="refresh"
                label="Refresh series"
                disabled={state.loading}
                action={() => void run(() => model.refresh(query))}
              />
            </View>
            <LibraryChips
              api={api}
              kinds={seriesKinds}
              value={state.filters.library}
              onChange={(library) =>
                void run(() => model.refresh(query, { ...state.filters, library }))
              }
            />
          </>
        )
      }
      renderItem={({ item }) => (
        <MediaPoster
          api={api}
          artwork={item.artwork}
          title={item.title}
          columns={grid.columns}
          meta={`${item.available_count}/${item.episode_count} episodes`}
          disabled={state.loading}
          open={() => {
            setReview(null);
            void run(() => model.select(item.id));
          }}
          actions={() => [
            {
              title: "Play next",
              disabled: item.available_count === 0,
              action: () => void run(() => playNext(item.id)),
            },
            { title: "Episodes", action: () => void run(() => model.select(item.id)) },
            {
              title: "Add to watchlist",
              action: () =>
                void run(async () => {
                  await api.request("/api/v1/watchlist", "PUT", {
                    target: { type: "series", id: item.id },
                    saved: true,
                  });
                }),
            },
            ...(admin
              ? [
                  {
                    title: "Scan library",
                    action: () =>
                      void run(async () => {
                        await api.request(`/api/v1/libraries/${item.library_id}/scan`, "POST");
                      }),
                  },
                ]
              : []),
          ]}
        />
      )}
      ListFooterComponent={
        filesOpen ? (
          <>
            {state.loading && <Text style={styles.text}>Loading unmatched files</Text>}
            {!state.loading && state.reviews.length === 0 && (
              <Text style={styles.text}>No files need matching.</Text>
            )}
            {state.reviews.length > 0 && <Text style={styles.heading}>Match files</Text>}
            {state.reviews.map((entry) => (
              <View key={entry.item.id}>
                <Text style={styles.text}>{entry.item.title}</Text>
                <Button
                  title="Match"
                  action={() => {
                    setReview(entry);
                    setSeries("");
                    setTitle("");
                    setSeason("");
                    setEpisodes("");
                    setAbsolute("");
                  }}
                />
              </View>
            ))}
            {state.reviewCursor && (
              <Button
                title="More files"
                disabled={state.loading}
                action={() => void run(() => model.moreReviews())}
              />
            )}
            {review && (
              <View style={styles.item}>
                <Text style={styles.heading}>{review.item.title}</Text>
                <Button title="New series" selected={!series} action={() => setSeries("")} />
                {state.series
                  .filter(
                    (entry) =>
                      entry.library_id === review.item.library_id &&
                      entry.kind === review.item.kind,
                  )
                  .map((entry) => (
                    <Button
                      key={entry.id}
                      title={entry.title}
                      selected={series === entry.id}
                      action={() => setSeries(entry.id)}
                    />
                  ))}
                {!series && (
                  <>
                    <Text style={styles.text}>Series title</Text>
                    <Input
                      style={styles.input}
                      accessibilityLabel="Series title"
                      value={title}
                      onChangeText={setTitle}
                      maxLength={300}
                    />
                  </>
                )}
                <Text style={styles.text}>Season</Text>
                <Input
                  style={styles.input}
                  accessibilityLabel="Season"
                  value={season}
                  onChangeText={setSeason}
                  keyboardType="number-pad"
                />
                <Text style={styles.text}>Episodes</Text>
                <Input
                  style={styles.input}
                  accessibilityLabel="Episodes"
                  value={episodes}
                  onChangeText={setEpisodes}
                />
                <Text style={styles.text}>Absolute episodes</Text>
                <Input
                  style={styles.input}
                  accessibilityLabel="Absolute episodes"
                  value={absolute}
                  onChangeText={setAbsolute}
                />
                <Button
                  title="Save match"
                  disabled={state.loading}
                  action={() =>
                    void run(async () => {
                      const numbers = (value: string) => {
                        if (!value.trim()) return [];
                        if (!/^\d+(\s*,\s*\d+)*$/.test(value.trim()))
                          throw new Error("Enter episode numbers separated by commas.");
                        return value.split(",").map(Number);
                      };
                      if (season !== "" && !/^\d+$/.test(season))
                        throw new Error("Enter a season number.");
                      await model.assign(review.item.id, {
                        series_id: series || null,
                        series_title: series ? null : title,
                        season: season === "" ? null : Number(season),
                        episode_numbers: numbers(episodes),
                        absolute_episode_numbers: numbers(absolute),
                      });
                      setReview(null);
                    })
                  }
                />
                <Button title="Cancel" action={() => setReview(null)} />
              </View>
            )}
          </>
        ) : undefined
      }
    />
  );
}
