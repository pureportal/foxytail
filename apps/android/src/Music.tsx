import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { MusicLibrary as Library, MusicQueue, Playlists, allMusic } from "@foxytail/features";
import { Button, useStyles } from "./controls";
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
  const styles = useStyles();
  const [view, setView] = useState<MusicView>("albums");
  const library = useMemo(() => new Library(api), [api]);
  const playlists = useMemo(() => new Playlists(api), [api]);
  useEffect(() => {
    if (showQueue) setView("queue");
  }, [showQueue]);
  useEffect(() => {
    void run(async () => {
      await library.refresh();
      if (initialRelease) await library.selectRelease(initialRelease);
    });
    setView("albums");
    return () => library.clear();
  }, [library, run, initialRelease]);
  useEffect(() => {
    void run(async () => {
      await Promise.all([playlists.refresh(), queue.restore()]);
    });
    return () => playlists.clear();
  }, [playlists, queue, run]);
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.row}>
        {(
          [
            ["albums", "Albums"],
            ["artists", "Artists"],
            ["queue", "Queue"],
            ["playlists", "Playlists"],
            ["tracks", "Tracks"],
          ] as const
        ).map(([value, title]) => (
          <Button
            key={value}
            title={title}
            selected={view === value}
            action={() => setView(value)}
          />
        ))}
      </View>
      {view === "albums" && (
        <MusicLibrary
          api={api}
          admin={admin}
          model={library}
          run={run}
          play={play}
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
      {view === "playlists" && <MusicPlaylists model={playlists} run={run} play={play} />}
      {view === "tracks" && <MusicTracks model={playlists} run={run} play={play} queue={queue} />}
    </View>
  );
}
