import { useEffect, useEffectEvent, useRef, useState } from "react";
import type shaka from "shaka-player";
import { offlineEntryLabel, type OfflineEntry, type OfflineLibrary } from "@foxytail/features";
import { Icon, type IconName } from "../Icon";
import { PlayerSurface } from "../PlayerSurface";
import { PlayerTimeline } from "../PlayerTimeline";
import { SubtitleOverlay } from "../SubtitleOverlay";
import { Spinner } from "../Spinner";
import { readPlayerPreferences } from "../playerPreferences";
import { offlineSource, type OfflineSource } from "./desktopStore";
import "../player.css";

const SAVE_INTERVAL = 15_000;

type Playback = { position: number; duration: number; buffered: number; paused: boolean };

function Control({
  icon,
  label,
  className = "",
  disabled,
  onClick,
}: {
  icon: IconName;
  label: string;
  className?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`player-icon-button ${className}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} filled={icon === "play" || icon === "pause"} />
    </button>
  );
}

export function OfflinePlayer({
  library,
  entry,
  queue,
  onClose,
  onError,
}: {
  library: OfflineLibrary;
  entry: OfflineEntry;
  queue: OfflineEntry[];
  onClose: () => void;
  onError: (error: unknown) => void;
}) {
  const element = useRef<HTMLMediaElement | null>(null);
  const adaptive = useRef<shaka.Player | null>(null);
  const [current, setCurrent] = useState(entry);
  const [source, setSource] = useState<OfflineSource | null>(null);
  const [failure, setFailure] = useState("");
  const [ready, setReady] = useState(false);
  const [goingToTime, setGoingToTime] = useState(false);
  const [caption, setCaption] = useState<number | null>(null);
  const [playback, setPlayback] = useState<Playback>({
    position: 0,
    duration: entry.metadata.duration,
    buffered: 0,
    paused: true,
  });
  const [preferences] = useState(readPlayerPreferences);
  const music = current.metadata.kind === "music";
  const index = queue.findIndex((candidate) => candidate.item_id === current.item_id);
  const previous = index > 0 ? queue[index - 1] : undefined;
  const next = index >= 0 ? queue[index + 1] : undefined;
  const lastSaved = useRef(0);

  const save = useEffectEvent(async () => {
    const media = element.current;
    if (!media || !ready || !Number.isFinite(media.currentTime)) return;
    lastSaved.current = Date.now();
    await library.saveProgress(
      current.item_id,
      media.currentTime,
      Number.isFinite(media.duration) ? media.duration : current.metadata.duration,
    );
  });

  useEffect(() => {
    let disposed = false;
    setReady(false);
    setFailure("");
    setSource(null);
    void offlineSource(current.item_id)
      .then((loaded) => {
        if (disposed) return;
        setSource(loaded);
        const forced = loaded.subtitles.findIndex((subtitle) => subtitle.forced);
        setCaption(forced >= 0 ? forced : null);
      })
      .catch((error) => {
        if (!disposed) setFailure(error instanceof Error ? error.message : String(error));
      });
    return () => {
      disposed = true;
    };
  }, [current.item_id]);

  useEffect(() => {
    const media = element.current;
    if (!media || !source) return;
    let disposed = false;
    const start =
      current.progress && !current.progress.watched ? Math.max(0, current.progress.position) : 0;
    const begin = () => {
      if (disposed) return;
      if (start > 0) media.currentTime = start;
      setReady(true);
      void media.play().catch(() => undefined);
    };
    if (source.kind === "hls") {
      void import("shaka-player")
        .then(async ({ default: shakaModule }) => {
          if (disposed) return;
          shakaModule.polyfill.installAll();
          const player = new shakaModule.Player();
          adaptive.current = player;
          await player.attach(media);
          await player.load(source.media, start);
          if (!disposed) {
            setReady(true);
            void media.play().catch(() => undefined);
          }
        })
        .catch(() => {
          if (!disposed)
            setFailure("This download can't be played. Delete it and download it again.");
        });
    } else {
      media.src = source.media;
      media.addEventListener("loadedmetadata", begin, { once: true });
    }
    return () => {
      disposed = true;
      media.removeEventListener("loadedmetadata", begin);
      void adaptive.current?.destroy();
      adaptive.current = null;
    };
  }, [source]);

  useEffect(() => {
    const media = element.current;
    if (!media) return;
    Array.from(media.textTracks).forEach((track, position) => {
      track.mode = position === caption ? "hidden" : "disabled";
    });
  }, [caption, source, ready]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!element.current?.paused && Date.now() - lastSaved.current >= SAVE_INTERVAL)
        void save().catch(onError);
    }, SAVE_INTERVAL);
    return () => {
      clearInterval(timer);
      void save().catch(onError);
    };
  }, [current.item_id, onError]);

  const update = () => {
    const media = element.current;
    if (!media) return;
    const buffered = media.buffered.length ? media.buffered.end(media.buffered.length - 1) : 0;
    setPlayback({
      position: media.currentTime,
      duration: Number.isFinite(media.duration) ? media.duration : current.metadata.duration,
      buffered,
      paused: media.paused,
    });
  };

  const seek = (position: number) => {
    const media = element.current;
    if (media) media.currentTime = Math.max(0, Math.min(position, playback.duration || position));
  };

  const go = async (target: OfflineEntry | undefined) => {
    await save();
    if (target) setCurrent(target);
    else onClose();
  };

  const toggle = () => {
    const media = element.current;
    if (!media) return;
    if (media.paused) void media.play().catch(onError);
    else media.pause();
  };

  const MediaElement = music ? "audio" : "video";
  return (
    <PlayerSurface
      title={offlineEntryLabel(current)}
      element={element}
      keepControlsVisible={!ready || Boolean(failure) || music}
      onClose={() => void go(undefined).catch(onError)}
    >
      <div className="player-viewport player-fit-contain">
        {music && source?.artwork && (
          <img className="offline-player-artwork" src={source.artwork} alt="" />
        )}
        <MediaElement
          ref={(node: HTMLMediaElement | null) => {
            element.current = node;
          }}
          playsInline
          onTimeUpdate={update}
          onDurationChange={update}
          onProgress={update}
          onPlay={update}
          onPause={() => {
            update();
            void save().catch(onError);
          }}
          onEnded={() => void go(next).catch(onError)}
          onError={() =>
            setFailure(
              "This download can't be played on this device. Delete it and download it again.",
            )
          }
        >
          {source?.subtitles.map((subtitle, position) => (
            <track
              key={subtitle.path}
              kind="subtitles"
              src={subtitle.path}
              label={subtitle.label}
              srcLang={subtitle.language ?? undefined}
              default={position === caption}
            />
          ))}
        </MediaElement>
        {!music && <SubtitleOverlay element={element} preferences={preferences} shift={0} />}
      </div>
      <div className="player-feedback">
        {failure && (
          <div className="player-error" role="alert">
            <p>{failure}</p>
          </div>
        )}
        {!ready && !failure && <Spinner label="Loading playback" />}
      </div>
      <div className="playback-console">
        <PlayerTimeline
          position={playback.position}
          buffered={playback.buffered}
          duration={playback.duration}
          chapters={[]}
          loop={null}
          disabled={!ready || !playback.duration}
          goingToTime={goingToTime}
          onGoToTime={setGoingToTime}
          onSeek={seek}
        />
        <div className="player-actions">
          <div className="player-transport">
            {queue.length > 1 && (
              <Control
                icon="skipBack"
                label={music ? "Previous track" : "Previous episode"}
                className={previous ? "player-queue-button" : "player-queue-button invisible"}
                onClick={() => void go(previous).catch(onError)}
              />
            )}
            <Control
              icon="replay"
              label="Back 10 seconds"
              disabled={!ready}
              onClick={() => seek(playback.position - 10)}
            />
            <Control
              icon={playback.paused ? "play" : "pause"}
              label={playback.paused ? "Play" : "Pause"}
              className="player-toggle"
              disabled={!ready}
              onClick={toggle}
            />
            <Control
              icon="forward"
              label="Forward 10 seconds"
              disabled={!ready}
              onClick={() => seek(playback.position + 10)}
            />
            {queue.length > 1 && (
              <Control
                icon="skipForward"
                label={music ? "Next track" : "Next episode"}
                className={next ? "player-queue-button" : "player-queue-button invisible"}
                onClick={() => void go(next).catch(onError)}
              />
            )}
          </div>
          <div className="player-tools">
            {source && source.subtitles.length > 0 && (
              <label className="offline-player-captions">
                <Icon name="captions" />
                <select
                  aria-label="Subtitles"
                  value={caption ?? ""}
                  onChange={(event) =>
                    setCaption(event.target.value === "" ? null : Number(event.target.value))
                  }
                >
                  <option value="">Off</option>
                  {source.subtitles.map((subtitle, position) => (
                    <option key={subtitle.path} value={position}>
                      {subtitle.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {document.fullscreenEnabled && !music && (
              <Control
                icon="fullscreen"
                label="Fullscreen"
                onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen();
                  else void element.current?.closest(".player-window")?.requestFullscreen();
                }}
              />
            )}
          </div>
        </div>
      </div>
    </PlayerSurface>
  );
}
