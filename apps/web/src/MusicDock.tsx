import { useEffect, useRef, useState, type RefObject } from "react";
import type { FileTracks, Item, PlaybackSession } from "@foxytail/contracts";
import { chapterTime, type LyricsView, type SleepTimer } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { ArtworkImage } from "./ArtworkImage";
import { Icon } from "./Icon";
import { Lyrics } from "./Lyrics";
import { SleepTimerField } from "./SleepTimerField";
import { invoke } from "./native";
import { Spinner } from "./Spinner";
import type { NativeSnapshot } from "./windowsPlayback";
import "./music-dock.css";

const dockExpandedKey = "foxytail.dock.expanded";

export function MusicDock({
  api,
  element,
  item,
  session,
  source,
  ready,
  engine,
  engineReason,
  nativeState,
  error,
  lyrics,
  sleepTimer,
  transitioning,
  onSeek,
  onClose,
  onError,
  onHide,
  onSave,
  onMediaFailed,
  onEnded,
  onNext,
  onPrevious,
}: {
  api: Api;
  element: RefObject<HTMLMediaElement | null>;
  item: Item;
  session: PlaybackSession | null;
  source?: FileTracks;
  ready: boolean;
  engine: "native" | "html";
  engineReason: string;
  nativeState: NativeSnapshot | null;
  error: string;
  lyrics?: LyricsView;
  sleepTimer?: SleepTimer;
  transitioning: RefObject<boolean>;
  onSeek: (position: number) => Promise<void>;
  onClose: () => void;
  onError: (error: unknown) => void;
  onHide: () => void;
  onSave: () => void;
  onMediaFailed: (media: HTMLMediaElement) => void;
  onEnded: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
}) {
  const [html, setHtml] = useState({ position: 0, paused: true, volume: 1, muted: false });
  const [scrubbing, setScrubbing] = useState<number | null>(null);
  const [more, setMore] = useState(() => sessionStorage.getItem(dockExpandedKey) === "true");
  const scrubber = useRef<HTMLInputElement>(null);
  const native = engine === "native";
  const timeline = session?.plan.startPosition ?? 0;
  const position = native ? (nativeState?.position ?? 0) : html.position + timeline;
  const duration = native ? (nativeState?.duration ?? 0) : (session?.plan.duration ?? 0);
  const paused = native ? (nativeState?.paused ?? true) : html.paused;
  const commit = useRef(onSeek);
  commit.current = onSeek;
  const fail = useRef(onError);
  fail.current = onError;
  useEffect(() => {
    const node = scrubber.current;
    if (!node) return;
    const change = () => {
      void commit.current(Number(node.value)).catch(fail.current);
      setScrubbing(null);
    };
    node.addEventListener("change", change);
    return () => node.removeEventListener("change", change);
  }, []);
  const sync = (media: HTMLMediaElement) =>
    setHtml({
      position: media.currentTime,
      paused: media.paused,
      volume: media.volume,
      muted: media.muted,
    });
  const toggle = async () => {
    if (native) {
      if (paused) sleepTimer?.resume();
      await invoke("control_player", {
        action: paused ? "play" : "pause",
        sessionId: session?.sessionId,
      });
      if (!paused) onSave();
      return;
    }
    const media = element.current;
    if (!media) return;
    if (media.paused) await media.play();
    else media.pause();
  };
  const artist = String(item.metadata.artist ?? "");
  const album = String(item.metadata.album ?? "");
  const video = source?.tracks.find((track) => track.kind === "video");
  const shown = scrubbing ?? Math.min(position, duration || position);
  return (
    <section className="now-playing" aria-label="Now playing" data-expanded={more || undefined}>
      <audio
        ref={(node) => {
          element.current = node;
        }}
        autoPlay
        hidden
        onTimeUpdate={(event) => sync(event.currentTarget)}
        onPlay={(event) => {
          sync(event.currentTarget);
          if (ready) sleepTimer?.resume();
          sleepTimer?.check();
        }}
        onPause={(event) => {
          sync(event.currentTarget);
          if (!transitioning.current) onSave();
        }}
        onVolumeChange={(event) => sync(event.currentTarget)}
        onEnded={onEnded}
        onError={(event) => onMediaFailed(event.currentTarget)}
      />
      <div className="now-playing-title">
        {item.artwork && <ArtworkImage api={api} artwork={item.artwork} square />}
        <div>
          <h2>{item.title}</h2>
          {(artist || album) && <p>{[artist, album].filter(Boolean).join(" · ")}</p>}
        </div>
      </div>
      <div className="now-playing-transport">
        {onPrevious && (
          <button
            className="player-icon-button now-playing-previous"
            aria-label="Previous track"
            onClick={onPrevious}
          >
            <Icon name="skipBack" />
          </button>
        )}
        <button
          className="player-icon-button now-playing-toggle"
          aria-label={paused ? "Play" : "Pause"}
          disabled={!ready}
          onClick={() => void toggle().catch(onError)}
        >
          {ready ? <Icon name={paused ? "play" : "pause"} filled={paused} /> : <Spinner />}
        </button>
        {onNext && (
          <button className="player-icon-button" aria-label="Next track" onClick={onNext}>
            <Icon name="skipForward" />
          </button>
        )}
      </div>
      <div className="now-playing-timeline">
        <span>{chapterTime(shown)}</span>
        <input
          ref={scrubber}
          aria-label="Position"
          type="range"
          min={0}
          max={duration || 1}
          step={0.1}
          value={shown}
          disabled={!ready || !duration}
          onChange={(event) => setScrubbing(Number(event.target.value))}
        />
        <span>{chapterTime(duration)}</span>
      </div>
      <div className="now-playing-tools">
        {!native && (
          <>
            <button
              className="player-icon-button now-playing-mute"
              aria-label={html.muted ? "Unmute" : "Mute"}
              onClick={() => {
                if (element.current) element.current.muted = !element.current.muted;
              }}
            >
              <Icon name={html.muted || html.volume === 0 ? "volumeMuted" : "volume"} />
            </button>
            <input
              className="now-playing-volume"
              aria-label="Volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={html.muted ? 0 : html.volume}
              onChange={(event) => {
                if (element.current) {
                  element.current.volume = Number(event.target.value);
                  element.current.muted = false;
                }
              }}
            />
          </>
        )}
        <button
          className="player-icon-button now-playing-more"
          aria-label={more ? "Fewer player options" : "More player options"}
          aria-expanded={more}
          onClick={() => {
            setMore(!more);
            try {
              sessionStorage.setItem(dockExpandedKey, String(!more));
            } catch (error) {
              onError(error);
            }
          }}
        >
          <Icon name={more ? "chevronDown" : "chevronUp"} />
        </button>
        <button className="player-icon-button" aria-label="Close player" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="now-playing-extras">
        {lyrics && <Lyrics model={lyrics} source={ready ? session : null} position={position} />}
        {sleepTimer && <SleepTimerField model={sleepTimer} />}
        <details className={session ? "now-playing-details" : "now-playing-details invisible"}>
          <summary>Playback details</summary>
          {session && (
            <dl>
              <dt>Player</dt>
              <dd>{native ? "Native" : "Browser"}</dd>
              {engineReason && (
                <>
                  <dt>Player change</dt>
                  <dd>{engineReason}</dd>
                </>
              )}
              <dt>Mode</dt>
              <dd>{session.plan.mode}</dd>
              {video && (
                <>
                  <dt>Video</dt>
                  <dd>{session.plan.videoCodec}</dd>
                </>
              )}
              <dt>Audio</dt>
              <dd>{session.plan.audioCodec || "None"}</dd>
              {nativeState?.hardware_decoder && (
                <>
                  <dt>Decoder</dt>
                  <dd>{nativeState.hardware_decoder}</dd>
                </>
              )}
              {session.plan.reasonCodes.length > 0 && (
                <>
                  <dt>Reason</dt>
                  <dd>{session.plan.reasonCodes.join(", ")}</dd>
                </>
              )}
            </dl>
          )}
        </details>
        {item.protected && <button onClick={onHide}>Hide protected libraries</button>}
      </div>
      {error && (
        <p className="now-playing-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
