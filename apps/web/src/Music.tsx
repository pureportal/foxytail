import { useEffect, useMemo, useRef } from "react";
import type { Api } from "@foxytail/sdk";
import { MusicLibrary as Library, MusicQueue, Playlists, planFeatures } from "@foxytail/features";
import { AddToPlaylistProvider } from "./AddToPlaylist";
import { useLocked } from "./plan/usePlan";
import { MusicLibrary } from "./MusicLibrary";
import { MusicPlaylists } from "./MusicPlaylists";
import { MusicQueueView } from "./MusicQueueView";
import { MusicTracks } from "./MusicTracks";
import "./music.css";
import type { MusicDetail, ReturnTo } from "./routes";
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
  detail,
  onDetail,
  back,
}: {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  mayLeave: () => Promise<boolean>;
  play: (items: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
  resume: () => Promise<void>;
  clear: () => Promise<void>;
  detail: MusicDetail | null;
  onDetail: (detail: MusicDetail | null) => void;
  back: ReturnTo;
}) {
  const model = useMemo(() => new Playlists(api), [api]);
  const library = useMemo(() => new Library(api), [api]);
  const [view, setView] = useBrowsingChoice(api, "music-view", views, "Albums");
  const smartLocked = useLocked(api, planFeatures.smartPlaylists);
  const loaded = useRef<Playlists | null>(null);
  useEffect(() => {
    if (loaded.current === model) return;
    void run(async () => {
      await model.refresh();
      loaded.current = model;
    });
  }, [run, model]);
  const shown = useRef<MusicDetail | null>(null);
  useEffect(() => {
    const changed = detail ?? shown.current;
    if (changed && detail?.id !== shown.current?.id)
      setView(changed.kind === "album" ? "Albums" : "Playlists");
    shown.current = detail;
  }, [detail?.id]);
  const openAlbum = (id: string) => onDetail({ kind: "album", id });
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
      <AddToPlaylistProvider model={model} run={run}>
        <div hidden={view !== "Albums"}>
          <MusicLibrary
            api={api}
            admin={admin}
            model={library}
            run={run}
            play={play}
            queue={queue}
            album={detail?.kind === "album" ? detail.id : null}
            onAlbum={(id) => onDetail(id ? { kind: "album", id } : null)}
            back={back}
          />
        </div>
        <div hidden={view !== "Playlists"}>
          <MusicPlaylists
            model={model}
            run={run}
            mayLeave={mayLeave}
            play={play}
            queue={queue}
            detail={detail}
            onPlaylist={(id) => onDetail({ kind: "playlist", id })}
            back={back}
            openAlbum={openAlbum}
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
            openAlbum={openAlbum}
          />
        </div>
        {view === "Queue" && (
          <MusicQueueView
            api={api}
            queue={queue}
            run={run}
            resume={resume}
            clear={clear}
            openAlbum={openAlbum}
          />
        )}
      </AddToPlaylistProvider>
    </div>
  );
}
