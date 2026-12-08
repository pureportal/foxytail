import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import { MusicLibrary as Library, MusicQueue, Playlists, planFeatures } from "@foxytail/features";
import { useLocked } from "./plan/usePlan";
import { MusicLibrary } from "./MusicLibrary";
import { MusicPlaylists } from "./MusicPlaylists";
import { MusicQueueView } from "./MusicQueueView";
import { MusicTracks } from "./MusicTracks";
import "./music.css";
import { TabIndicator } from "./TabIndicator";
import { useBrowsingChoice } from "./useBrowsingPreferences";

const views = ["Albums", "Playlists", "Tracks", "Queue"] as const;
export function Music({
  api,
  admin,
  run,
  mayLeave,
  play,
  queue,
  resume,
  clear,
  initialRelease,
}: {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  mayLeave: () => Promise<boolean>;
  play: (items: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
  resume: () => Promise<void>;
  clear: () => Promise<void>;
  initialRelease?: string | null;
}) {
  const model = useMemo(() => new Playlists(api), [api]);
  const library = useMemo(() => new Library(api), [api]);
  const [view, setView] = useBrowsingChoice(api, "music-view", views, "Albums");
  const queueState = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const smartLocked = useLocked(api, planFeatures.smartPlaylists);
  useEffect(() => {
    void run(() => model.refresh());
    return () => model.clear();
  }, [run, model]);
  useEffect(() => {
    if (initialRelease) setView("Albums");
  }, [initialRelease]);
  return (
    <div className="music-workspace">
      <div className="page-heading">
        <h1>Music</h1>
        <nav className="music-navigation" aria-label="Music views">
          <TabIndicator />
          {views.map((name) => (
            <button
              key={name}
              aria-current={view === name ? "page" : undefined}
              onClick={() => setView(name)}
            >
              {name}
            </button>
          ))}
        </nav>
      </div>
      <div hidden={view !== "Albums"}>
        <MusicLibrary
          api={api}
          admin={admin}
          model={library}
          run={run}
          play={play}
          queue={queue}
          initialRelease={initialRelease}
        />
      </div>
      <div hidden={view !== "Playlists"}>
        <MusicPlaylists
          model={model}
          run={run}
          mayLeave={mayLeave}
          play={play}
          queueBusy={queueState.busy}
          addTracks={() => setView("Tracks")}
          smartLocked={smartLocked}
        />
      </div>
      <div hidden={view !== "Tracks"}>
        <MusicTracks
          model={model}
          queue={queue}
          run={run}
          play={play}
          choosePlaylist={() => setView("Playlists")}
          openAlbum={(release) => {
            setView("Albums");
            void run(() => library.selectRelease(release));
          }}
        />
      </div>
      <div hidden={view !== "Queue"}>
        <MusicQueueView queue={queue} run={run} resume={resume} clear={clear} />
      </div>
    </div>
  );
}
