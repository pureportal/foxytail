import { showDialog } from "./ConfirmDialog";
import { useState } from "react";
import { FlatList, ScrollView, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { MoviePlaybackInput, MovieVersion } from "@foxytail/contracts";
import {
  chapterTime,
  extraTypes,
  fileSizeLabel,
  mediaFormats,
  movieEditionLabel,
  resolutionLabel,
  runtimeLabel,
  trackLanguages,
  type Movies,
  type RelatedTitleFilter,
} from "@foxytail/features";
import { MetadataEditor } from "./metadata/MetadataEditor";
import { TitleStateButtons } from "./TitleStateButtons";
import { pageScroll, Button, Chip, useStyles } from "./controls";
import { MediaHero } from "./MediaPoster";
import { MovieVersionRequest, useMovieVersionSource } from "./MovieVersionRequest";
import { DownloadAction } from "./offline/DownloadAction";
import { OverviewText } from "./OverviewText";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";
import {
  KeyCrew,
  TitleAbout,
  TitleCast,
  TitleFacts,
  TitleSection,
  TitleTagline,
  TrailerButton,
} from "./TitleDetails";
import { usePalette } from "./palette";
import { textStyles } from "./typography";
import { RememberedLanguages } from "./RememberedLanguages";
import { TitleFranchises } from "./TitleFranchises";
import { useBack, type ReturnTo } from "./useBack";

type MovieState = ReturnType<Movies["getSnapshot"]>;
type Start = (version?: MovieVersion, resume?: boolean, position?: number) => void;

function languages(names: string[], limit = 4) {
  return names.length > limit
    ? `${names.slice(0, limit).join(", ")} +${names.length - limit}`
    : names.join(", ");
}

function Badge({ label, strong = false }: { label: string; strong?: boolean }) {
  const palette = usePalette();
  return (
    <Text
      style={[
        textStyles.small,
        {
          fontWeight: "700",
          color: strong ? palette.onAccent : palette.text,
          backgroundColor: strong ? palette.accent : palette.hairlineStrong,
          borderRadius: 4,
          paddingHorizontal: 6,
          overflow: "hidden",
        },
      ]}
    >
      {label}
    </Text>
  );
}

function VersionCard({
  version,
  disabled,
  resume,
  start,
  chapters,
  onDelete,
}: {
  version: MovieVersion;
  disabled: boolean;
  resume: boolean;
  start: Start;
  chapters: () => void;
  onDelete?: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const audio = trackLanguages(version.tracks, "audio");
  const subtitles = trackLanguages(version.tracks, "subtitle");
  const facts = [
    fileSizeLabel(version.size),
    runtimeLabel(Math.round(version.duration / 60)),
    version.bitrate ? `${(version.bitrate / 1_000_000).toFixed(1)} Mbps` : "",
  ].filter(Boolean);
  const unavailable = disabled || !version.available;
  return (
    <View style={[styles.item, { gap: 8, opacity: version.available ? 1 : 0.6 }]}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {version.resolution && <Badge strong label={resolutionLabel(version.resolution)} />}
        {mediaFormats(version.tracks).map((format) => (
          <Badge key={format} label={format} />
        ))}
        {version.extraType && <Badge label={extraTypes[version.extraType]} />}
        {!version.available && <Badge label="Unavailable" />}
      </View>
      {facts.length > 0 && <Text style={styles.text}>{facts.join(" · ")}</Text>}
      {audio.length > 0 && (
        <Text style={styles.muted}>
          Audio <Text style={{ color: palette.text }}>{languages(audio)}</Text>
        </Text>
      )}
      {subtitles.length > 0 && (
        <Text style={styles.muted}>
          Subtitles <Text style={{ color: palette.text }}>{languages(subtitles)}</Text>
        </Text>
      )}
      <Text numberOfLines={2} style={styles.muted}>
        {version.filename}
      </Text>
      <View style={styles.row}>
        <Button
          icon="play"
          title="Play"
          label={`Play ${version.filename}`}
          disabled={unavailable}
          action={() => start(version)}
        />
        {resume && (
          <Button title="From start" disabled={unavailable} action={() => start(version, false)} />
        )}
        {version.chapters.length > 0 && (
          <Button
            title={`${version.chapters.length} chapters`}
            disabled={unavailable}
            action={chapters}
          />
        )}
        {onDelete && (
          <Button
            icon="trash"
            title="Delete"
            label={`Delete ${version.filename}`}
            destructive
            disabled={disabled}
            action={onDelete}
          />
        )}
      </View>
    </View>
  );
}

export function MovieDetail({
  api,
  admin,
  back,
  model,
  state,
  run,
  play,
  browse,
  openPerson,
  tag,
  openFranchise,
}: {
  api: Api;
  admin: boolean;
  back: ReturnTo;
  model: Movies;
  state: MovieState;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (movie: string, input: Omit<MoviePlaybackInput, "capabilities">) => Promise<void>;
  browse: (filter: RelatedTitleFilter) => void;
  openPerson: (name: string) => void;
  tag: (tag: string) => void;
  openFranchise: (id: string) => void;
}) {
  const styles = useStyles();
  const [chapterVersion, setChapterVersion] = useState<MovieVersion | null>(null);
  const [editing, setEditing] = useState(false);
  const editableItem = state.versions.find((version) => !version.extraType)?.item;
  const [resolution, setResolution] = useState<number | null>(null);
  useBack(back.action);
  const selected = state.selected!;
  const movie = selected.movie;
  const details = selected.details;
  const metadata = selected.metadata;
  const versionSource = useMovieVersionSource(
    api,
    admin && state.versions.length > 0 ? movie.id : null,
    run,
  );
  const disabled = state.loading || state.busy;
  const overview =
    typeof metadata?.overview === "string" ? metadata.overview : (details?.overview ?? "");
  const genres = Array.isArray(metadata?.genres)
    ? metadata.genres.filter((genre): genre is string => typeof genre === "string")
    : (details?.genres ?? movie.genres);
  const edition = selected.editions.find((item) => item.id === state.edition);
  const resolutions = edition?.resolutions ?? [];
  const chosenResolution =
    resolution !== null && resolutions.includes(resolution) ? resolution : (resolutions[0] ?? null);
  const editionVersions = state.versions.filter(
    (version) => !version.extraType && version.editionId === state.edition && version.available,
  );
  const chosenVersion =
    resolutions.length > 1
      ? editionVersions.find((version) => version.resolution === chosenResolution)
      : undefined;
  const offlineVersion = chosenVersion ?? editionVersions[0];
  const resumes = (id: string | null | undefined) =>
    Boolean(selected.editions.find((item) => item.id === id)?.resume?.position);
  const start: Start = (version, resume = true, position) =>
    void run(() =>
      play(movie.id, {
        editionId: version?.extraType ? null : state.edition,
        fileId: version?.fileId ?? null,
        expectedFingerprint: version?.fingerprint ?? null,
        resume,
        startPosition: position ?? null,
      }),
    );
  const versions = (rows: MovieVersion[]) =>
    rows.map((version) => (
      <VersionCard
        key={version.fileId}
        version={version}
        disabled={disabled}
        resume={resumes(version.editionId)}
        start={start}
        chapters={() => setChapterVersion(version)}
        onDelete={
          admin
            ? () =>
                showDialog(
                  "Delete file?",
                  `${version.filename} will be permanently deleted from disk.`,
                  [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Delete",
                      style: "destructive",
                      onPress: () => void run(() => model.deleteFile(version.fileId)),
                    },
                  ],
                )
            : undefined
        }
      />
    ));
  return (
    <ScrollView {...pageScroll}>
      <View style={styles.row}>
        <Button icon="back" title={back.label} action={back.action} />
        {admin && (
          <Button
            icon="edit"
            title="Edit"
            disabled={!editableItem}
            action={() => setEditing(true)}
          />
        )}
      </View>
      {editing && editableItem && (
        <MetadataEditor
          api={api}
          item={editableItem}
          run={run}
          movie={movie.id}
          onArtworkChange={async (artwork) => model.updateArtwork(movie.id, artwork)}
          onSaved={() => model.select(movie.id)}
          onClose={() => setEditing(false)}
        />
      )}
      <MediaHero api={api} artwork={movie.artwork} title={movie.title}>
        <TitleFacts
          details={details}
          year={movie.year}
          genres={genres}
          watched={{ label: "Watched", shown: movie.watched }}
          ending={{ duration: offlineVersion?.duration, resume: edition?.resume }}
        />
        <TitleTagline details={details} />
        {overview !== "" && <OverviewText text={overview} />}
        <KeyCrew details={details} openPerson={openPerson} />
        {movie.availableCount === 0 && <Text style={styles.muted}>Not on disk</Text>}
        {selected.editions.length > 1 && (
          <View style={styles.row}>
            {selected.editions.map((item) => (
              <Button
                key={item.id}
                title={movieEditionLabel(item.name)}
                disabled={disabled}
                selected={state.edition === item.id}
                action={() => void run(() => model.edition(item.id))}
              />
            ))}
          </View>
        )}
        {selected.editions.some((item) => item.resolutions.length > 1) && (
          <View accessibilityLabel="Resolution" style={[styles.actions, { gap: 6 }]}>
            {resolutions.map((entry) => (
              <Chip
                key={entry}
                title={resolutionLabel(entry)}
                selected={entry === chosenResolution}
                disabled={disabled}
                action={() => setResolution(entry)}
              />
            ))}
          </View>
        )}
        <View style={styles.row}>
          {edition && (
            <Button
              primary
              preferredFocus
              icon="play"
              title={edition.resume?.position ? "Resume movie" : "Play movie"}
              disabled={disabled || !edition.availableCount}
              action={() => start(chosenVersion)}
            />
          )}
          {offlineVersion && !movie.protected && (
            <DownloadAction
              items={[offlineVersion.item.id]}
              fileId={offlineVersion.fileId}
              title={movie.title}
              compact
            />
          )}
          <TrailerButton details={details} run={run} />
          <TitleStateButtons
            type="movie"
            favorite={movie.favorite}
            watched={movie.watched}
            started={state.selected!.editions.some((entry) => Boolean(entry.resume?.position))}
            disabled={disabled}
            onFavorite={(favorite) => void run(() => model.setFavorite(movie.id, favorite))}
            onWatched={(watched) => void run(() => model.setWatched(movie.id, watched))}
            watchlisted={movie.watchlisted}
            onWatchlisted={(watchlisted) =>
              void run(() => model.setWatchlisted(movie.id, watchlisted))
            }
          />
        </View>
      </MediaHero>
      <RememberedLanguages api={api} title={{ kind: "movie", id: movie.id }} run={run} />
      <TitleCast api={api} details={details} openPerson={openPerson} />
      <TitleFranchises api={api} run={run} filter={{ movieId: movie.id }} open={openFranchise}>
        {versionSource !== undefined && (
          <>
            {state.versions.length > 0 && (
              <TitleSection title={state.versions.length > 1 ? "Versions" : "File"}>
                {versions(state.versions)}
                {versionSource && (
                  <MovieVersionRequest
                    key={movie.id}
                    api={api}
                    movie={movie}
                    source={versionSource}
                    resolutions={selected.editions.flatMap((item) => item.resolutions)}
                  />
                )}
                {state.versionCursor && (
                  <Button
                    title="More versions"
                    disabled={disabled}
                    action={() => void run(() => model.more("versions"))}
                  />
                )}
              </TitleSection>
            )}
            {selected.extraCount > 0 && (
              <TitleSection title="Extras">
                {versions(state.extras)}
                {state.extraCursor && (
                  <Button
                    title="More extras"
                    disabled={disabled}
                    action={() => void run(() => model.more("extras"))}
                  />
                )}
              </TitleSection>
            )}
            <TitleAbout details={details} browse={browse} openPerson={openPerson} tag={tag} />
          </>
        )}
      </TitleFranchises>
      {chapterVersion && (
        <ThemedModal title="Chapters" close={() => setChapterVersion(null)}>
          <FlatList
            removeClippedSubviews={!Platform.isTV}
            style={{ flexGrow: 0 }}
            data={chapterVersion.chapters}
            keyExtractor={(chapter) => String(chapter.index)}
            renderItem={({ item: chapter }) => (
              <Button
                title={`${chapterTime(chapter.start)}${chapter.title ? `  ${chapter.title}` : ""}`}
                disabled={disabled || !chapterVersion.available}
                action={() => {
                  setChapterVersion(null);
                  start(chapterVersion, false, chapter.start);
                }}
              />
            )}
          />
        </ThemedModal>
      )}
    </ScrollView>
  );
}
