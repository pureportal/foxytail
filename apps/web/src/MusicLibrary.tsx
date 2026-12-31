import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { MusicCredit, MusicEntityKind, MusicRelease, MusicTrack } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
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
import { ArtworkImage } from "./ArtworkImage";
import { useAddToPlaylist } from "./AddToPlaylist";
import { MusicMetadataEditor } from "./MusicMetadataEditor";
import { MediaHero } from "./MediaHero";
import { Icon } from "./Icon";
import { InfiniteScroll } from "./InfiniteScroll";
import { LoadFailed } from "./LoadFailed";
import { MoreButton, useContextMenu, type MenuAction } from "./ContextMenu";
import { SectionSpinner, Spinner } from "./Spinner";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { DownloadButton } from "./offline/DownloadButton";
import { useCatalogFocus } from "./useCatalogFocus";
import { useDetailScroll } from "./useDetailScroll";
import type { ReturnTo } from "./routes";
import "./title-filters.css";

function CreditLinks({
  credits,
  disabled,
  onArtist,
}: {
  credits: readonly MusicCredit[];
  disabled: boolean;
  onArtist: (id: string) => void;
}) {
  return credits.map((credit, index) => (
    <Fragment key={`${credit.artistId}:${credit.position}`}>
      <button
        type="button"
        className="link-button"
        disabled={disabled}
        onClick={() => onArtist(credit.artistId)}
      >
        {credit.name}
      </button>
      {index < credits.length - 1 && (credit.joinphrase || ", ")}
    </Fragment>
  ));
}

function TrackCredits({
  track,
  albumArtists,
  disabled,
  onArtist,
}: {
  track: MusicTrack;
  albumArtists: string;
  disabled: boolean;
  onArtist: (id: string) => void;
}) {
  const performers = track.credits.filter((credit) => credit.role === "artist");
  const groups = (["composer", "performer", "conductor", "producer"] as const)
    .map((role) => [role, track.credits.filter((credit) => credit.role === role)] as const)
    .filter(([, credits]) => credits.length > 0);
  const featured = performers.length > 0 && creditNames(performers) !== albumArtists;
  if (!featured && !groups.length) return null;
  return (
    <p className="album-track-credits">
      {featured && (
        <span>
          <CreditLinks credits={performers} disabled={disabled} onArtist={onArtist} />
        </span>
      )}
      {groups.map(([role, credits]) => (
        <span key={role}>
          {musicRoleLabels[role]}:{" "}
          <CreditLinks credits={credits} disabled={disabled} onArtist={onArtist} />
        </span>
      ))}
    </p>
  );
}

function AlbumTrack({
  track,
  number,
  albumArtists,
  disabled,
  onArtist,
  onPlay,
  onPlayNext,
  onQueue,
  onAddToPlaylist,
}: {
  track: MusicTrack;
  number: string;
  albumArtists: string;
  disabled: boolean;
  onArtist: (id: string) => void;
  onPlay: () => void;
  onPlayNext: () => void;
  onQueue: () => void;
  onAddToPlaylist: () => void;
}) {
  const context = useContextMenu(`${track.item.title} actions`, () => [
    { label: "Play", icon: "play", onSelect: onPlay },
    { label: "Play next", icon: "skipForward", onSelect: onPlayNext },
    { label: "Add to queue", icon: "plus", onSelect: onQueue },
    { label: "Add to playlist", icon: "music", onSelect: onAddToPlaylist },
  ]);
  return (
    <li className="album-track">
      <button
        className="album-track-play"
        aria-label={`Play ${track.item.title}`}
        onClick={onPlay}
        {...context.triggerProps}
      >
        <span className="album-track-number">{number}</span>
        <span className="album-track-title">{track.item.title}</span>
        <Icon name="play" filled />
      </button>
      <span className="album-track-duration">{trackDuration(trackSeconds(track.item))}</span>
      <TrackCredits
        track={track}
        albumArtists={albumArtists}
        disabled={disabled}
        onArtist={onArtist}
      />
      {context.menu}
    </li>
  );
}

function AlbumCard({
  api,
  release,
  showArtists,
  onOpen,
  actions,
}: {
  api: Api;
  release: MusicRelease;
  showArtists: boolean;
  onOpen: () => void;
  actions: () => MenuAction[];
}) {
  const artists = showArtists ? creditNames(releaseCredits(release.artists)) : "";
  const context = useContextMenu(`${release.title} actions`, actions);
  return (
    <article className="album-card-item" data-media-id={release.id}>
      <button
        className="album-card"
        aria-label={`Open ${release.title}`}
        onClick={onOpen}
        {...context.triggerProps}
      >
        {release.artwork && <ArtworkImage api={api} artwork={release.artwork} square />}
        {!release.artwork && (
          <span className="album-placeholder">
            <Icon name="music" />
          </span>
        )}
        <h3>{release.title}</h3>
        {artists && <p>{artists}</p>}
        {release.edition && <p>{release.edition}</p>}
        {release.year && <p>{release.year}</p>}
      </button>
      <MoreButton label={`More for ${release.title}`} onOpen={context.openFrom} />
      {context.menu}
    </article>
  );
}

export function MusicLibrary({
  api,
  admin,
  model,
  run,
  play,
  queue,
  album,
  onAlbum,
  back,
}: {
  api: Api;
  admin: boolean;
  model: Library;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
  album: string | null;
  onAlbum: (id: string | null) => void;
  back: ReturnTo;
}) {
  const addToPlaylist = useAddToPlaylist();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [editor, setEditor] = useState<{ kind: MusicEntityKind; id: string } | null>(null);
  const selected = state.selected?.release.id === album ? state.selected.release : null;
  const keepScroll = useDetailScroll(album);
  const { list } = useCatalogFocus<HTMLDivElement>(album ?? undefined);
  const albumCredits = selected ? releaseCredits(selected.artists) : [];
  const albumArtists = creditNames(albumCredits);
  const browse = (change: Partial<MusicBrowse>) => {
    if (album) onAlbum(null);
    void run(() => model.browse(change));
  };
  const openArtist = (id: string) => {
    if (album) onAlbum(null);
    void run(() => model.openArtist(id));
  };
  const loaded = useRef<Library | null>(null);
  const openAlbum = useCallback(
    async (id: string | null) => {
      if (loaded.current !== model) {
        await model.refresh();
        loaded.current = model;
      }
      if (id) await model.selectRelease(id);
      else if (model.getSnapshot().selected) model.closeRelease();
    },
    [model],
  );
  useEffect(() => {
    const shown = model.getSnapshot().selected?.release.id ?? null;
    if (loaded.current !== model || shown !== album) void run(() => openAlbum(album));
  }, [model, run, openAlbum, album]);
  const filters = [
    state.label
      ? { key: "label", label: state.label, icon: "disk" as const, clear: { label: "" } }
      : null,
    state.year !== null
      ? { key: "year", label: String(state.year), icon: "calendar" as const, clear: { year: null } }
      : null,
  ].filter((filter) => filter !== null);
  const duration = !state.trackCursor ? albumDuration(state.tracks) : null;
  const albumActions = (release: MusicRelease): MenuAction[] => [
    {
      label: "Play album",
      icon: "play",
      onSelect: () => void run(async () => play(await model.releaseItems(release.id))),
    },
    {
      label: "Play next",
      icon: "skipForward",
      onSelect: () =>
        void run(async () => {
          await queue.enqueueNext(await model.releaseItems(release.id));
        }),
    },
    {
      label: "Add to queue",
      icon: "plus",
      onSelect: () =>
        void run(async () => {
          await queue.enqueue(await model.releaseItems(release.id));
        }),
    },
    {
      label: "Add to playlist",
      icon: "music",
      onSelect: () => void run(async () => addToPlaylist(await model.releaseItems(release.id))),
    },
    ...(admin
      ? [
          "separator" as const,
          {
            label: "Edit album",
            icon: "edit",
            onSelect: () => setEditor({ kind: "release", id: release.id }),
          } as const,
        ]
      : []),
  ];
  return (
    <section aria-label="Music library">
      {editor && admin && (
        <MusicMetadataEditor
          api={api}
          {...editor}
          close={() => setEditor(null)}
          onChange={() => model.reloadMetadata()}
          onArtworkChange={async (artwork) => model.updateArtwork(editor.kind, editor.id, artwork)}
        />
      )}
      {album && (
        <div className="music-library-tools">
          <button className="media-back button-with-icon" onClick={back.action}>
            <Icon name="back" />
            {back.label}
          </button>
          {admin && selected && (
            <button
              className="button-with-icon"
              onClick={() => setEditor({ kind: "release", id: selected.id })}
            >
              <Icon name="edit" />
              Edit
            </button>
          )}
        </div>
      )}
      {selected ? (
        <>
          <MediaHero api={api} artwork={selected.artwork} square>
            <h2>{selected.title}</h2>
            {albumCredits.length > 0 && (
              <p className="album-artists">
                <CreditLinks
                  credits={albumCredits}
                  disabled={state.loading}
                  onArtist={openArtist}
                />
              </p>
            )}
            <div className="media-facts">
              {selected.edition && <span>{selected.edition}</span>}
              {selected.year && (
                <button
                  type="button"
                  className="link-button"
                  disabled={state.loading}
                  onClick={() => browse({ ...allMusic, year: selected.year! })}
                >
                  {selected.year}
                </button>
              )}
              {selected.label && (
                <button
                  type="button"
                  className="link-button"
                  disabled={state.loading}
                  onClick={() => browse({ ...allMusic, label: selected.label! })}
                >
                  {selected.label}
                </button>
              )}
              {selected.catalogNumber && <span>{selected.catalogNumber}</span>}
              <span>
                {selected.trackCount} {selected.trackCount === 1 ? "track" : "tracks"}
              </span>
              {selected.discCount > 1 && <span>{selected.discCount} discs</span>}
              {duration && <span>{duration}</span>}
            </div>
            {selected.genres.length > 0 && (
              <ul className="tag-list" aria-label="Genres">
                {selected.genres.map((genre) => (
                  <li key={genre}>
                    <button
                      type="button"
                      disabled={state.loading}
                      onClick={() => browse({ ...allMusic, genre })}
                    >
                      {genre}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="media-playback">
              <button
                className="primary button-with-icon"
                disabled={state.loading || !state.tracks.length}
                onClick={() =>
                  void run(async () => {
                    await play(await model.albumItems());
                  })
                }
              >
                <Icon name="play" filled />
                Play album
              </button>
              <DownloadButton
                items={state.tracks
                  .filter((track) => track.item.available !== false)
                  .map((track) => track.item.id)}
                title={selected.title}
                label="Download album"
                compact
              />
            </div>
          </MediaHero>
          <ol className="album-tracks">
            {state.tracks.map((track) => (
              <AlbumTrack
                key={track.item.id}
                track={track}
                number={`${
                  state.selected!.discs.length > 1 && track.discNumber != null
                    ? `${track.discNumber}.`
                    : ""
                }${track.number ?? track.positionLabel}`}
                albumArtists={albumArtists}
                disabled={state.loading}
                onArtist={openArtist}
                onPlay={() =>
                  void run(async () => {
                    const ids = await model.albumItems();
                    const position = ids.indexOf(track.item.id);
                    if (position < 0)
                      throw new Error(
                        "This track is unavailable. Refresh music and choose another track.",
                      );
                    await play(ids, position);
                  })
                }
                onPlayNext={() =>
                  void run(async () => {
                    await queue.enqueueNext([track.item.id]);
                  })
                }
                onQueue={() =>
                  void run(async () => {
                    await queue.enqueue([track.item.id]);
                  })
                }
                onAddToPlaylist={() => addToPlaylist([track.item.id])}
              />
            ))}
          </ol>
          {state.trackCursor && (
            <button disabled={state.loading} onClick={() => void run(() => model.moreTracks())}>
              More album tracks
            </button>
          )}
          {state.related.length > 0 && albumCredits[0] && (
            <section className="music-related" aria-labelledby="music-related">
              <div className="section-heading music-section-heading">
                <h2 id="music-related">More by {albumCredits[0].name}</h2>
                <button
                  type="button"
                  className="link-button"
                  disabled={state.loading}
                  onClick={() => openArtist(albumCredits[0]!.artistId)}
                >
                  See all
                </button>
              </div>
              <div className="album-grid">
                {state.related.map((release) => (
                  <AlbumCard
                    key={release.id}
                    api={api}
                    release={release}
                    showArtists={false}
                    onOpen={() => onAlbum(release.id)}
                    actions={() => albumActions(release)}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      ) : album ? (
        state.failed && !state.loading ? (
          <LoadFailed retry={() => void run(() => openAlbum(album))} />
        ) : (
          <SectionSpinner label="Loading album" />
        )
      ) : (
        <>
          <div className="section-heading music-section-heading">
            <h2>{state.artists.length > 0 ? "Artists" : "Albums"}</h2>
            <button
              className="icon-button"
              aria-label="Refresh music"
              disabled={state.loading}
              onClick={() => void run(() => model.refresh())}
            >
              {state.loading ? <Spinner /> : <Icon name="refresh" />}
            </button>
          </div>
          <div className="artist-choices">
            {(state.artists.length > 0 || state.artist) && (
              <button
                aria-pressed={!state.artist}
                disabled={state.loading}
                onClick={() => browse({ artist: null })}
              >
                All artists
              </button>
            )}
            {state.artists.map((artist) => (
              <article className="artist-choice" key={artist.id}>
                {artist.artwork && <ArtworkImage api={api} artwork={artist.artwork} square />}
                <button
                  aria-pressed={state.artist?.id === artist.id}
                  disabled={state.loading}
                  onClick={() => browse({ artist })}
                >
                  {artist.name}
                </button>
                {admin && (
                  <button
                    className="artist-edit icon-button"
                    aria-label={`Edit artist ${artist.name}`}
                    onClick={() => setEditor({ kind: "artist", id: artist.id })}
                  >
                    <Icon name="edit" />
                  </button>
                )}
              </article>
            ))}
            {state.artistCursor && (
              <button disabled={state.loading} onClick={() => void run(() => model.moreArtists())}>
                More artists
              </button>
            )}
          </div>
          {state.artists.length > 0 && (
            <h2>{state.artist ? `Albums by ${state.artist.name}` : "Albums"}</h2>
          )}
          {state.genres.length > 0 && (
            <ul className="tag-list music-genres" aria-label="Genres">
              {state.genres.map((genre) => {
                const pressed = genre.name.toLowerCase() === state.genre.toLowerCase();
                return (
                  <li key={genre.name}>
                    <button
                      type="button"
                      aria-pressed={pressed}
                      disabled={state.loading}
                      onClick={() => browse({ genre: pressed ? "" : genre.name })}
                    >
                      {genre.name}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {filters.length > 0 && (
            <div className="title-filter-chips" role="group" aria-label="Active filters">
              {filters.map((filter) => (
                <button
                  key={filter.key}
                  type="button"
                  className="title-filter-chip"
                  aria-label={`Remove ${filter.key} ${filter.label}`}
                  disabled={state.loading}
                  onClick={() => browse(filter.clear)}
                >
                  <Icon name={filter.icon} />
                  <span>{filter.label}</span>
                  <Icon name="close" />
                </button>
              ))}
            </div>
          )}
          {!state.loading && !state.releases.length && state.failed && (
            <LoadFailed retry={() => void run(() => model.refresh())} />
          )}
          {!state.loading && !state.releases.length && !state.failed && (
            <div className="empty-state">
              <Icon name="music" />
              <h2>
                {state.artist || state.genre || state.label || state.year !== null
                  ? "No matching albums"
                  : "No albums yet"}
              </h2>
            </div>
          )}
          {state.loading && !state.releases.length && <MediaGridSkeleton square />}
          <div ref={list} className="album-grid">
            {state.releases.map((release) => (
              <AlbumCard
                key={release.id}
                api={api}
                release={release}
                showArtists={!state.artist}
                onOpen={() => {
                  keepScroll();
                  onAlbum(release.id);
                }}
                actions={() => albumActions(release)}
              />
            ))}
          </div>
          {state.releaseCursor && (
            <InfiniteScroll
              cursor={state.releaseCursor}
              loading={state.loading}
              label="Loading more albums"
              onMore={() => void run(() => model.moreReleases())}
            />
          )}
        </>
      )}
    </section>
  );
}
