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
  showQueue,
  initialRelease,
  returnTo,
}: {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items?: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
  showQueue: number;
  initialRelease?: string | null;
  returnTo?: ReturnTo;
}) {
  const [view, setView] = useState<MusicView>("albums");
  const library = useMemo(() => new Library(api), [api]);
  const playlists = useMemo(() => new Playlists(api), [api]);
  const smartLocked = useLocked(api, planFeatures.smartPlaylists);
  const [shownQueue, setShownQueue] = useState(showQueue);
  if (showQueue !== shownQueue) {
    setShownQueue(showQueue);
    setView("queue");
  }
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
  return (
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
            change={setView}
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
      {view === "queue" && <MusicQueueControls api={api} run={run} play={play} queue={queue} />}
      {view === "playlists" && (
        <MusicPlaylists model={playlists} run={run} play={play} smartLocked={smartLocked} />
      )}
      {view === "tracks" && <MusicTracks model={playlists} run={run} play={play} queue={queue} />}
    </View>
  );
}
