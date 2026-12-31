import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import type { Api } from "@foxytail/sdk";
import {
  MusicLibrary as Library,
  MusicQueue,
  Playlists,
  allMusic,
  planFeatures,
} from "@foxytail/features";
import { AddToPlaylistProvider } from "./AddToPlaylist";
import { useLocked } from "./plan/usePlan";
import { PageHeading, Tabs } from "./PageHeading";
import { MusicLibrary } from "./MusicLibrary";
import { MusicArtists } from "./MusicArtists";
import { MusicPlaylists } from "./MusicPlaylists";
import { MusicTracks } from "./MusicTracks";
import { MusicQueueControls } from "./MusicQueueControls";
import type { ReturnTo } from "./useBack";

type MusicView = "albums" | "artists" | "queue" | "playlists" | "tracks";

export function Music({
  api,
  admin,
  run,
  play,
  queue,
  startOnQueue,
  initialRelease,
  returnTo,
}: {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items?: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
  startOnQueue: boolean;
  initialRelease?: string | null;
  returnTo?: ReturnTo;
}) {
  const [view, setView] = useState<MusicView>(startOnQueue ? "queue" : "albums");
  const [queueCleared, setQueueCleared] = useState(false);
  const library = useMemo(() => new Library(api), [api]);
  const playlists = useMemo(() => new Playlists(api), [api]);
  const smartLocked = useLocked(api, planFeatures.smartPlaylists);
  const loadedLibrary = useRef<Library | null>(null);
  useEffect(() => {
    if (loadedLibrary.current === library) return;
    loadedLibrary.current = library;
    void run(async () => {
      await library.refresh();
      if (initialRelease) await library.selectRelease(initialRelease);
    });
  }, [library, run, initialRelease]);
  useEffect(() => {
    void run(async () => {
      await Promise.all([playlists.refresh(), queue.restore()]);
    });
    return () => playlists.clear();
  }, [playlists, queue, run]);
  const openAlbum = (release: string) => {
    setView("albums");
    void run(() => library.selectRelease(release));
  };
  return (
    <AddToPlaylistProvider model={playlists} run={run}>
      <View style={{ flex: 1 }}>
        <PageHeading
          title="Music"
          tabs={
            <Tabs
              options={[
                ["albums", "Albums"],
                ["playlists", "Playlists"],
                ["tracks", "Tracks"],
                ["queue", "Queue"],
                ["artists", "Artists"],
              ]}
              value={view}
              change={(next) => {
                setQueueCleared(false);
                setView(next);
              }}
              preferredFocus={queueCleared}
            />
          }
        />
        {view === "albums" && (
          <MusicLibrary
            api={api}
            admin={admin}
            model={library}
            run={run}
            play={play}
            queue={queue}
            returnTo={
              returnTo && initialRelease ? { ...returnTo, release: initialRelease } : undefined
            }
          />
        )}
        {view === "artists" && (
          <MusicArtists
            admin={admin}
            api={api}
            model={library}
            run={run}
            select={(artist) => {
              setView("albums");
              return library.browse({ ...allMusic, artist });
            }}
          />
        )}
        {view === "queue" && (
          <MusicQueueControls
            api={api}
            run={run}
            play={play}
            queue={queue}
            openAlbum={openAlbum}
            onCleared={() => setQueueCleared(true)}
          />
        )}
        {view === "playlists" && (
          <MusicPlaylists
            model={playlists}
            queue={queue}
            run={run}
            play={play}
            addTracks={() => setView("tracks")}
            openAlbum={openAlbum}
            smartLocked={smartLocked}
          />
        )}
        {view === "tracks" && (
          <MusicTracks
            model={playlists}
            run={run}
            play={play}
            queue={queue}
            openAlbum={openAlbum}
          />
        )}
      </View>
    </AddToPlaylistProvider>
  );
}
