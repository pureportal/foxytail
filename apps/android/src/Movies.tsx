import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { MediaHero, MediaPoster, usePosterColumns } from "./MediaPoster";
import { LibraryChips } from "./LibraryChips";

const movieKinds = ["movie"] as const;
import { ArtworkEditor } from "./ArtworkEditor";
import type {
  Movie,
  MovieVersion,
  MovieReview,
  ExtraType,
  MoviePlaybackInput,
} from "@foxytail/contracts";
import {
  defaultMovieFilters,
  Movies as Model,
  movieEditionLabel,
  movieVersionLabel,
  chapterTime,
  extraTypes,
} from "@foxytail/features";
import { Button, IconButton, Input, SearchField, useStyles } from "./controls";
import { DownloadAction } from "./offline/DownloadAction";

type Row =
  | { type: "movie"; movie: Movie }
  | { type: "version"; version: MovieVersion }
  | { type: "extra"; version: MovieVersion }
  | { type: "review"; review: MovieReview };
export function Movies({
  api,
  admin,
  run,
  play,
  initialMovie,
}: {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (movie: string, input: Omit<MoviePlaybackInput, "capabilities">) => Promise<void>;
  initialMovie?: string | null;
}) {
  const styles = useStyles();
  const grid = usePosterColumns();
  const model = useMemo(() => new Model(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [query, setQuery] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [review, setReview] = useState<MovieReview | null>(null);
  const [movie, setMovie] = useState("");
  const [edition, setEdition] = useState("");
  const [extra, setExtra] = useState<ExtraType | "">("");
  const [chapterVersion, setChapterVersion] = useState<MovieVersion | null>(null);
  useEffect(() => setChapterVersion(null), [state.selected?.movie.id, state.edition]);
  const disabled = state.loading || state.busy;
  const offlineVersion = state.versions.find(
    (version) => !version.extra_type && version.edition_id === state.edition && version.available,
  );
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      await model.refresh();
      if (!disposed && initialMovie) await model.select(initialMovie);
    });
    return () => {
      disposed = true;
      model.clear();
    };
  }, [model, run, initialMovie]);
  const start = (version?: MovieVersion, resume = true, position?: number) =>
    play(state.selected!.movie.id, {
      edition_id: version?.extra_type ? null : state.edition,
      file_id: version?.file_id ?? null,
      expected_fingerprint: version?.fingerprint ?? null,
      resume,
      start_at: position ?? null,
    });
  const rows: Row[] = state.selected
    ? [
        ...state.versions.map((version) => ({ type: "version" as const, version })),
        ...state.extras.map((version) => ({ type: "extra" as const, version })),
      ]
    : reviewing
      ? state.reviews.map((review) => ({ type: "review" as const, review }))
      : state.movies.map((movie) => ({ type: "movie" as const, movie }));
  const columns = state.selected || reviewing ? 1 : grid.columns;
  if (chapterVersion)
    return (
      <FlatList
        data={chapterVersion.chapters}
        keyExtractor={(chapter) => String(chapter.index)}
        ListHeaderComponent={
          <>
            <Button title="Back to versions" action={() => setChapterVersion(null)} />
            <Text style={styles.heading}>{chapterVersion.filename}</Text>
          </>
        }
        renderItem={({ item: chapter }) => (
          <Button
            title={`${chapterTime(chapter.start)}${chapter.title ? ` ${chapter.title}` : ""}`}
            disabled={disabled || !chapterVersion.available}
            action={() => void run(() => start(chapterVersion, false, chapter.start))}
          />
        )}
      />
    );
  return (
    <FlatList
      key={columns}
      numColumns={columns}
      onLayout={grid.onLayout}
      data={rows}
      onEndReachedThreshold={1.5}
      onEndReached={() => {
        if (state.movieCursor && !state.selected && !reviewing && !disabled)
          void run(() => model.more("movies"));
      }}
      keyExtractor={(row) =>
        row.type === "movie"
          ? `movie:${row.movie.id}`
          : row.type === "review"
            ? `review:${row.review.item.id}`
            : `${row.type}:${row.version.file_id}`
      }
      ListHeaderComponent={
        <>
          {state.selected ? (
            <>
              <View style={styles.row}>
                <Button icon="back" title="Back to movies" action={() => model.close()} />
              </View>
              <MediaHero
                api={api}
                artwork={state.selected.movie.artwork}
                title={state.selected.movie.title}
                meta={
                  [state.selected.movie.year, state.selected.movie.genres.slice(0, 2).join(" · ")]
                    .filter(Boolean)
                    .join("  ·  ") || undefined
                }
                overview={
                  typeof state.selected.metadata?.overview === "string"
                    ? state.selected.metadata.overview
                    : undefined
                }
              >
                <View style={styles.row}>
                  {state.selected.editions.map((item) => (
                    <Button
                      key={item.id}
                      title={movieEditionLabel(item.name)}
                      disabled={disabled}
                      selected={state.edition === item.id}
                      action={() => void run(() => model.edition(item.id))}
                    />
                  ))}
                </View>
                {state.edition && (
                  <Button
                    primary
                    icon="play"
                    title={
                      state.selected.editions.find((item) => item.id === state.edition)?.resume
                        ?.position
                        ? "Resume movie"
                        : "Play movie"
                    }
                    disabled={
                      disabled ||
                      !state.selected.editions.find((item) => item.id === state.edition)
                        ?.available_count
                    }
                    action={() => void run(() => start())}
                  />
                )}
                {offlineVersion && !state.selected.movie.protected && (
                  <DownloadAction
                    items={[offlineVersion.item.id]}
                    fileId={offlineVersion.file_id}
                    title={state.selected.movie.title}
                  />
                )}
              </MediaHero>
              {admin && (
                <ArtworkEditor
                  api={api}
                  kind="movie"
                  id={state.selected.movie.id}
                  title={state.selected.movie.title}
                  run={run}
                  onChange={async (artwork) =>
                    model.updateArtwork(state.selected!.movie.id, artwork)
                  }
                />
              )}
            </>
          ) : reviewing ? (
            <>
              <View style={styles.row}>
                <Button
                  icon="back"
                  title="Back to movies"
                  action={() => {
                    setReviewing(false);
                    setReview(null);
                  }}
                />
              </View>
              <Text style={styles.heading}>Movie matches</Text>
              {!state.loading && state.reviews.length === 0 && <Text>No movies to match</Text>}
            </>
          ) : (
            <>
              <Text accessibilityRole="header" style={[styles.heading, { marginTop: 4 }]}>
                Movies
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <SearchField
                  style={{ flex: 1, maxWidth: 420 }}
                  accessibilityLabel="Search movies"
                  placeholder="Search movies"
                  value={query}
                  maxLength={200}
                  editable={!disabled}
                  onChangeText={setQuery}
                  returnKeyType="search"
                  onSubmitEditing={() => void run(() => model.refresh(query))}
                />
                <IconButton
                  icon="refresh"
                  label="Refresh movies"
                  disabled={disabled}
                  action={() => void run(() => model.refresh(query))}
                />
              </View>
              <LibraryChips
                api={api}
                kinds={movieKinds}
                value={state.filters.library}
                onChange={(library) =>
                  void run(() => model.refresh(query, { ...state.filters, library }))
                }
              />
            </>
          )}
          {review && (
            <View style={styles.form}>
              <Text style={styles.text}>{review.item.title}</Text>
              <Text>Movie</Text>
              <View style={styles.row}>
                {state.movies
                  .filter((item) => item.library_id === review.item.library_id)
                  .map((item) => (
                    <Button
                      key={item.id}
                      title={item.title}
                      selected={movie === item.id}
                      disabled={disabled}
                      action={() => setMovie(item.id)}
                    />
                  ))}
              </View>
              <Text>Type</Text>
              <View style={styles.row}>
                <Button
                  title="Feature"
                  selected={!extra}
                  disabled={disabled}
                  action={() => setExtra("")}
                />
                {Object.entries(extraTypes).map(([value, label]) => (
                  <Button
                    key={value}
                    title={label}
                    selected={extra === value}
                    disabled={disabled}
                    action={() => setExtra(value as ExtraType)}
                  />
                ))}
              </View>
              {!extra && (
                <>
                  <Text>Edition</Text>
                  <Input
                    accessibilityLabel="Edition"
                    maxLength={120}
                    style={styles.input}
                    value={edition}
                    editable={!disabled}
                    onChangeText={setEdition}
                  />
                </>
              )}
              <Button
                title="Save movie match"
                disabled={disabled || !movie}
                action={() =>
                  void run(async () => {
                    await model.match(review.item.id, {
                      movie_id: movie,
                      edition: extra ? null : edition.trim() || null,
                      extra_type: extra || null,
                    });
                    setReview(null);
                  })
                }
              />
              <Button title="Cancel match" action={() => setReview(null)} />
            </View>
          )}
        </>
      }
      renderItem={({ item: row }) =>
        row.type === "movie" ? (
          <MediaPoster
            api={api}
            artwork={row.movie.artwork}
            title={row.movie.title}
            meta={[row.movie.year, row.movie.genres[0]].filter(Boolean).join(" · ") || undefined}
            columns={columns}
            disabled={disabled}
            open={() => void run(() => model.select(row.movie.id))}
            actions={() => [
              {
                title: "Play",
                disabled: row.movie.available_count === 0,
                action: () =>
                  void run(() =>
                    play(row.movie.id, {
                      edition_id: null,
                      file_id: null,
                      expected_fingerprint: null,
                      resume: true,
                      start_at: null,
                    }),
                  ),
              },
              { title: "Details", action: () => void run(() => model.select(row.movie.id)) },
              {
                title: "Add to watchlist",
                action: () =>
                  void run(async () => {
                    await api.request("/api/v1/watchlist", "PUT", {
                      target: { type: "movie", id: row.movie.id },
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
                          await api.request(
                            `/api/v1/libraries/${row.movie.library_id}/scan`,
                            "POST",
                          );
                        }),
                    },
                  ]
                : []),
            ]}
          />
        ) : row.type === "review" ? (
          <View style={styles.item}>
            <Text style={styles.text}>{row.review.item.title}</Text>
            <Button
              title="Match movie"
              disabled={disabled}
              action={() => {
                setReview(row.review);
                setMovie("");
                setEdition("");
                setExtra("");
                void run(() =>
                  model.refresh("", {
                    ...defaultMovieFilters,
                    library: row.review.item.library_id,
                  }),
                );
              }}
            />
          </View>
        ) : (
          <View style={styles.item}>
            <Text style={styles.text}>{movieVersionLabel(row.version)}</Text>
            {row.type === "extra" && row.version.extra_type && (
              <Text>{extraTypes[row.version.extra_type]}</Text>
            )}
            {!row.version.available && <Text>Unavailable</Text>}
            <Button
              title="Play version"
              disabled={disabled || !row.version.available}
              action={() => void run(() => start(row.version))}
            />
            {state.selected?.editions.find((item) => item.id === row.version.edition_id)?.resume
              ?.position ? (
              <Button
                title="Play from start"
                disabled={disabled || !row.version.available}
                action={() => void run(() => start(row.version, false))}
              />
            ) : null}
            {row.version.chapters.length > 0 && (
              <Button
                title="Chapters"
                disabled={disabled}
                action={() => setChapterVersion(row.version)}
              />
            )}
          </View>
        )
      }
      ListFooterComponent={
        <>
          {admin && !state.selected && !reviewing && (
            <Button
              title="Review movie matches"
              disabled={disabled}
              action={() =>
                void run(async () => {
                  await model.reviews();
                  setReviewing(true);
                })
              }
            />
          )}
          {state.versionCursor && (
            <Button
              title="More versions"
              disabled={disabled}
              action={() => void run(() => model.more("versions"))}
            />
          )}
          {state.extraCursor && (
            <Button
              title="More extras"
              disabled={disabled}
              action={() => void run(() => model.more("extras"))}
            />
          )}
          {state.reviewCursor && reviewing && !state.selected && (
            <Button
              title="More reviews"
              disabled={disabled}
              action={() => void run(() => model.more("reviews"))}
            />
          )}
        </>
      }
    />
  );
}
