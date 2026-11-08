import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { MusicCredit, MusicEntityKind } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { MusicLibrary as Library } from "@foxytail/features";
import { ArtworkImage } from "./ArtworkImage";
import { MusicMetadataEditor } from "./MusicMetadataEditor";
import { MediaHero } from "./MediaHero";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { DownloadButton } from "./offline/DownloadButton";

const creditNames = (credits: MusicCredit[]) =>
  credits.map((credit) => `${credit.name}${credit.joinphrase}`).join("");

function releaseArtists(credits: MusicCredit[]) {
  const albumArtists = credits.filter((credit) => credit.role === "album_artist");
  return creditNames(
    albumArtists.length ? albumArtists : credits.filter((credit) => credit.role === "artist"),
  );
}

export function MusicLibrary({
  api,
  admin,
  run,
  play,
  initialRelease,
}: {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position?: number) => Promise<void>;
  initialRelease?: string | null;
}) {
  const model = useMemo(() => new Library(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [editor, setEditor] = useState<{ kind: MusicEntityKind; id: string } | null>(null);
  const albumArtists = state.selected ? releaseArtists(state.selected.release.artists) : "";
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      await model.refresh();
      if (!disposed && initialRelease) await model.selectRelease(initialRelease);
    });
    return () => {
      disposed = true;
      model.clear();
    };
  }, [model, run, initialRelease]);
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
      {state.selected && (
        <div className="music-library-tools">
          <button className="media-back button-with-icon" onClick={() => model.closeRelease()}>
            <Icon name="back" />
            Back to albums
          </button>
          {admin && (
            <button
              className="button-with-icon"
              onClick={() => setEditor({ kind: "release", id: state.selected!.release.id })}
            >
              <Icon name="edit" />
              Edit
            </button>
          )}
        </div>
      )}
      {state.selected ? (
        <>
          <MediaHero api={api} artwork={state.selected.release.artwork} square>
            <h2>{state.selected.release.title}</h2>
            <div className="media-facts">
              {albumArtists && <span>{albumArtists}</span>}
              {state.selected.release.edition && <span>{state.selected.release.edition}</span>}
              {state.selected.release.year && <span>{state.selected.release.year}</span>}
            </div>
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
                title={state.selected.release.title}
                label="Download album"
              />
            </div>
          </MediaHero>
          <ol className="album-tracks">
            {state.tracks.map((track) => {
              const artists = creditNames(
                track.credits.filter((credit) => credit.role === "artist"),
              );
              const extra = track.credits
                .filter((credit) => !["artist", "album_artist"].includes(credit.role))
                .map((credit) => `${credit.role.replaceAll("_", " ")}: ${credit.name}`)
                .join(" · ");
              const detail = [artists !== albumArtists ? artists : "", extra]
                .filter(Boolean)
                .join(" · ");
              return (
                <li key={track.item.id}>
                  <button
                    className="album-track"
                    aria-label={`Play ${track.item.title}`}
                    onClick={() =>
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
                  >
                    <span className="album-track-number">
                      {state.selected!.discs.length > 1 && track.disc_number != null
                        ? `${track.disc_number}.`
                        : ""}
                      {track.number ?? track.position_label}
                    </span>
                    <span className="album-track-title">
                      {track.item.title}
                      {detail && <small>{detail}</small>}
                    </span>
                    <Icon name="play" filled />
                  </button>
                </li>
              );
            })}
          </ol>
          {state.trackCursor && (
            <button disabled={state.loading} onClick={() => void run(() => model.moreTracks())}>
              More album tracks
            </button>
          )}
        </>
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
            {state.artist && (
              <button
                disabled={state.loading}
                onClick={() => void run(() => model.selectArtist(null))}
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
                  onClick={() => void run(() => model.selectArtist(artist))}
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
          {state.artists.length > 0 && <h2>Albums</h2>}
          {!state.loading && !state.releases.length && (
            <div className="empty-state">
              <Icon name="music" />
              <h2>No albums yet</h2>
            </div>
          )}
          <div className="album-grid">
            {state.releases.map((release) => {
              const artists = state.artist ? "" : releaseArtists(release.artists);
              return (
                <article key={release.id}>
                  <button
                    className="album-card"
                    disabled={state.loading}
                    aria-label={`Open ${release.title}`}
                    onClick={() => void run(() => model.selectRelease(release.id))}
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
                </article>
              );
            })}
          </div>
          {state.releaseCursor && (
            <button disabled={state.loading} onClick={() => void run(() => model.moreReleases())}>
              More albums
            </button>
          )}
        </>
      )}
    </section>
  );
}
