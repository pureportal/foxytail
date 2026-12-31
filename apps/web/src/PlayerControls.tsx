import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type shaka from "shaka-player";
import type { FileTracks, PlaybackSession, Track } from "@foxytail/contracts";
import {
  chapterTime,
  partAt,
  skipLabel,
  type QualityOption,
  type SleepTimer,
} from "@foxytail/features";
import { Icon, type IconName } from "./Icon";
import { PlayerSettingsMenu, playbackRates } from "./PlayerSettingsMenu";
import { PlayerShortcuts } from "./PlayerShortcuts";
import { PlayerStats } from "./PlayerStats";
import { PlayerTimeline } from "./PlayerTimeline";
import { PlayerTrackMenu, type SubtitleChoice } from "./PlayerTrackMenu";
import { PlayerTranscript } from "./PlayerTranscript";
import { PointerFollowSettings } from "./PointerFollowSettings";
import { subtitleLines } from "./subtitleLines";
import { usePlayerGestures } from "./usePlayerGestures";
import { usePlayerShortcuts } from "./usePlayerShortcuts";
import { savePlaybackRate, type PlayerPreferences } from "./playerPreferences";
import type { PointerFollow } from "./pointerFollow";
import { useAmbientPlayer } from "./settings/ambient/useAmbientPlayer";

const panelFocusable = "button, input, select, textarea, [tabindex='0']";
type Panel = "tracks" | "lines" | "chapters" | "follow" | "settings" | "shortcuts" | null;

const heldRate = 2;

const fits: PlayerPreferences["fit"][] = ["contain", "cover", "fill"];
const fitNames = { contain: "Fit", cover: "Fill", fill: "Stretch" };

function snapshot(media: HTMLMediaElement | null) {
  let buffered = 0;
  let bufferedEnd = 0;
  if (media) {
    for (let index = 0; index < media.buffered.length; index++) {
      if (
        media.buffered.start(index) <= media.currentTime &&
        media.buffered.end(index) >= media.currentTime
      ) {
        bufferedEnd = media.buffered.end(index);
        buffered = bufferedEnd - media.currentTime;
        break;
      }
    }
  }
  const video = media instanceof HTMLVideoElement ? media : null;
  const quality = video?.getVideoPlaybackQuality();
  return {
    position: media?.currentTime ?? 0,
    paused: media?.paused ?? true,
    rate: media?.playbackRate ?? 1,
    volume: media?.volume ?? 1,
    muted: media?.muted ?? false,
    buffered,
    bufferedEnd,
    width: video?.videoWidth ?? 0,
    height: video?.videoHeight ?? 0,
    dropped: quality?.droppedVideoFrames ?? 0,
    frames: quality?.totalVideoFrames ?? 0,
    waiting: Boolean(media && !media.paused && media.readyState < 3),
  };
}

function ControlButton({
  icon,
  label,
  className = "",
  disabled,
  filled,
  expanded,
  pressed,
  onClick,
}: {
  icon: IconName;
  label: string;
  className?: string;
  disabled?: boolean;
  filled?: boolean;
  expanded?: boolean;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`player-icon-button ${className}`}
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} filled={filled} />
    </button>
  );
}

export function PlayerControls({
  title,
  element,
  adaptive,
  session,
  files,
  ready,
  switching,
  preferences,
  quality,
  subtitleDelay,
  localSubtitle,
  resumed,
  queueLabel,
  upNext,
  sleepTimer,
  follow,
  onPreferences,
  onFollow,
  seekingTo,
  onSeek,
  onSeekBy,
  onError,
  onAudio,
  onSubtitle,
  onLoadSubtitle,
  onVideo,
  onVersion,
  onQuality,
  onSubtitleDelay,
  onNext,
  onPrevious,
}: {
  title: string;
  element: RefObject<HTMLMediaElement | null>;
  adaptive: RefObject<shaka.Player | null>;
  session: PlaybackSession | null;
  files: FileTracks[];
  ready: boolean;
  switching: boolean;
  preferences: PlayerPreferences;
  quality: QualityOption | null;
  subtitleDelay: number;
  localSubtitle: string | null;
  resumed: boolean;
  queueLabel: string;
  upNext?: string;
  sleepTimer?: SleepTimer;
  follow?: PointerFollow;
  onPreferences: (preferences: PlayerPreferences) => void;
  onFollow: (follow: PointerFollow) => void;
  seekingTo: number | null;
  onSeek: (position: number) => Promise<void>;
  onSeekBy: (seconds: number) => Promise<void>;
  onError: (error: unknown) => void;
  onAudio: (track: Track) => void;
  onSubtitle: (choice: SubtitleChoice) => void;
  onLoadSubtitle: (file: File) => Promise<void>;
  onVideo: (track: number) => void;
  onVersion: (file: string) => void;
  onQuality: (quality: QualityOption | null) => void;
  onSubtitleDelay: (milliseconds: number) => void;
  onNext?: () => void;
  onPrevious?: () => void;
}) {
  const [state, setState] = useState(() => snapshot(element.current));
  const [bandwidth, setBandwidth] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const panelElement = useRef<HTMLElement>(null);
  const panelOrigin = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const section = panelElement.current;
    if (panel && section) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && !section.contains(active))
        panelOrigin.current ??= active;
      const controls = [...section.querySelectorAll<HTMLElement>(panelFocusable)].filter(
        (control) => !control.closest(".player-panel > header") && !control.matches(":disabled"),
      );
      (controls.find((control) => control.ariaCurrent === "true") ?? controls[0])?.focus({
        preventScroll: true,
      });
      return;
    }
    const origin = panelOrigin.current;
    panelOrigin.current = null;
    if (
      origin?.isConnected &&
      (!document.activeElement || document.activeElement === document.body)
    )
      origin.focus({ preventScroll: true });
  }, [panel]);
  const [goingToTime, setGoingToTime] = useState(false);
  const [stats, setStats] = useState(false);
  const [flash, setFlash] = useState("");
  const [loop, setLoop] = useState<{ start: number; end: number | null } | null>(null);
  const [restartOffer, setRestartOffer] = useState<"pending" | "shown" | "over">(
    resumed ? "pending" : "over",
  );
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastCaption = useRef<SubtitleChoice>(null);
  const skippedSegments = useRef(new Set<number>());
  const rateBeforeHold = useRef<number | null>(null);
  const ambient = useAmbientPlayer(onError);
  const [current, setCurrent] = useState(session);
  if (session && session !== current) setCurrent(session);
  const source = current ? files.find((file) => file.fileId === current.fileId) : undefined;
  const duration = current?.plan.duration ?? 0;
  const timeline = session?.plan.startPosition ?? 0;
  const position = seekingTo ?? state.position + timeline;
  const chapters = source?.chapters ?? [];
  const chapter = partAt(chapters, position);
  const segment = partAt(source?.segments ?? [], position);
  const audioTracks = source?.tracks.filter((track) => track.kind === "audio") ?? [];
  const captionChoices: SubtitleChoice[] = [
    null,
    ...(source?.tracks
      .filter((track) => track.kind === "subtitle" && track.selectable)
      .map((track) => ({ track })) ?? []),
    ...(source?.sidecars.filter((track) => track.selectable).map((sidecar) => ({ sidecar })) ?? []),
  ];
  const activeCaption = captionChoices.findIndex((choice) =>
    choice?.track
      ? choice.track.index === current?.plan.subtitleTrack
      : choice?.sidecar
        ? choice.sidecar.id === current?.plan.subtitleFileId
        : current?.plan.subtitleTrack == null && !current?.plan.subtitleFileId,
  );
  useEffect(() => {
    const media = element.current;
    if (!media) return;
    const update = () => {
      setState({
        ...snapshot(media),
        rate: adaptive.current?.getPlaybackRate() ?? media.playbackRate,
      });
      setBandwidth(adaptive.current?.getStats().estimatedBandwidth ?? 0);
      setFullscreen(Boolean(document.fullscreenElement));
    };
    const events = [
      "timeupdate",
      "play",
      "pause",
      "progress",
      "volumechange",
      "ratechange",
      "waiting",
      "playing",
      "loadedmetadata",
      "emptied",
    ];
    for (const event of events) media.addEventListener(event, update);
    document.addEventListener("fullscreenchange", update);
    update();
    const timer = setInterval(update, 1000);
    return () => {
      for (const event of events) media.removeEventListener(event, update);
      document.removeEventListener("fullscreenchange", update);
      clearInterval(timer);
    };
  }, [element, adaptive]);
  useEffect(() => () => clearTimeout(flashTimer.current), []);
  useEffect(() => {
    if (ready && restartOffer === "pending") setRestartOffer("shown");
  }, [ready, restartOffer]);
  useEffect(() => {
    if (restartOffer !== "shown") return;
    const timer = setTimeout(() => setRestartOffer("over"), 10000);
    return () => clearTimeout(timer);
  }, [restartOffer]);
  useEffect(() => {
    if (activeCaption > 0) lastCaption.current = captionChoices[activeCaption] ?? null;
  }, [activeCaption, current?.sessionId]);
  useEffect(() => {
    if (loop?.end != null && position >= loop.end) void onSeek(loop.start).catch(onError);
  }, [loop, position]);
  const announce = (message: string) => {
    setFlash(message);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(""), 1400);
  };
  useEffect(() => {
    if (!ready || !preferences.skipIntros || !segment || segment.kind === "credits") return;
    if (skippedSegments.current.has(segment.start)) return;
    skippedSegments.current.add(segment.start);
    announce(segment.kind === "recap" ? "Recap skipped" : "Intro skipped");
    void onSeek(segment.end).catch(onError);
  }, [ready, preferences.skipIntros, segment?.start]);
  const toggle = async () => {
    const media = element.current;
    if (!media || !ready) return;
    if (media.paused) await media.play();
    else media.pause();
  };
  const toggleFullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await element.current?.closest(".player-window")?.requestFullscreen();
  };
  const togglePictureInPicture = async () => {
    const video = element.current;
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else if (video instanceof HTMLVideoElement) {
      await video.requestPictureInPicture();
      if (document.fullscreenElement) await document.exitFullscreen();
    }
  };
  const seekBy = (seconds: number) => {
    void onSeekBy(seconds).catch(onError);
    announce(`${seconds > 0 ? "+" : "−"}${Math.abs(seconds)} s`);
  };
  const applyRate = (rate: number) => {
    if (adaptive.current) adaptive.current.trickPlay(rate);
    else if (element.current) element.current.playbackRate = rate;
  };
  const setRate = (rate: number) => {
    applyRate(rate);
    try {
      savePlaybackRate(rate);
    } catch (error) {
      onError(error);
    }
  };
  const saveFrame = () => {
    const video = element.current;
    if (!(video instanceof HTMLVideoElement) || !video.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return onError(new Error("The frame could not be saved."));
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${title} ${Math.floor(position)}s.png`;
      link.click();
      URL.revokeObjectURL(link.href);
      announce("Frame saved");
    }, "image/png");
  };
  const closePanel = () => {
    if (goingToTime) {
      setGoingToTime(false);
      return true;
    }
    if (!panel) return false;
    setPanel(null);
    return true;
  };
  const subtitlesShown =
    (activeCaption > 0 || Boolean(localSubtitle)) && !current?.plan.subtitleBurnIn;
  const holdSpeed = (active: boolean) => {
    if (active) {
      if (!ready || element.current?.paused) return;
      rateBeforeHold.current = state.rate;
      applyRate(heldRate);
      clearTimeout(flashTimer.current);
      setFlash(`${heldRate}×`);
    } else if (rateBeforeHold.current !== null) {
      applyRate(rateBeforeHold.current);
      rateBeforeHold.current = null;
      setFlash("");
    }
  };
  const changeVolume = (change: number) => {
    const media = element.current;
    if (!media) return;
    media.muted = false;
    media.volume = Math.round(Math.min(1, Math.max(0, media.volume + change)) * 100) / 100;
    announce(`Volume ${Math.round(media.volume * 100)}%`);
  };
  const shiftSubtitles = (milliseconds: number) => {
    if (!subtitlesShown) return;
    const next = subtitleDelay + milliseconds;
    onSubtitleDelay(next);
    announce(`Subtitle delay ${next > 0 ? "+" : ""}${(next / 1000).toFixed(1)} s`);
  };
  usePlayerShortcuts(element, ready, {
    togglePlay: () => void toggle().catch(onError),
    seekBy,
    seekToFraction: (fraction) => void onSeek(duration * fraction).catch(onError),
    changeVolume,
    toggleMute: () => {
      if (element.current) element.current.muted = !element.current.muted;
    },
    toggleFullscreen: () => {
      if (document.fullscreenEnabled) void toggleFullscreen().catch(onError);
    },
    toggleSubtitles: () => {
      if (activeCaption > 0 || localSubtitle) onSubtitle(null);
      else {
        const choice = lastCaption.current ?? captionChoices[1];
        if (choice) onSubtitle(choice);
      }
    },
    nextSubtitle: () => {
      if (captionChoices.length > 1)
        onSubtitle(captionChoices[(activeCaption + 1) % captionChoices.length] ?? null);
    },
    nextAudio: () => {
      if (audioTracks.length < 2) return;
      const active = audioTracks.findIndex((track) => track.index === current?.plan.audioTrack);
      const next = audioTracks[(active + 1) % audioTracks.length];
      if (next) onAudio(next);
    },
    shiftSubtitles,
    stepSubtitleLine: (direction) => {
      const lines = subtitleLines(element.current);
      const line =
        direction > 0
          ? lines.find((entry) => entry.start > state.position + 0.05)
          : lines.findLast((entry) => entry.start < state.position - 0.5);
      if (line) void onSeek(line.start + timeline).catch(onError);
    },
    showSubtitleLines: () => {
      if (subtitlesShown) setPanel(panel === "lines" ? null : "lines");
    },
    goToTime: () => setGoingToTime(true),
    changeRate: (direction) => {
      const active = playbackRates.indexOf(state.rate);
      const rate =
        playbackRates[Math.min(playbackRates.length - 1, Math.max(0, active + direction))];
      if (rate) {
        setRate(rate);
        announce(`${rate}×`);
      }
    },
    stepFrame: (direction) => {
      const media = element.current;
      if (media?.paused) {
        const frameRate =
          source?.tracks.find((track) => track.index === current?.plan.videoTrack)?.frameRate || 24;
        media.currentTime = Math.max(0, media.currentTime + direction / frameRate);
      }
    },
    next: () => onNext?.(),
    previous: () => onPrevious?.(),
    cycleFit: () => {
      const fit = fits[(fits.indexOf(preferences.fit) + 1) % fits.length] ?? "contain";
      onPreferences({ ...preferences, fit });
      announce(fitNames[fit]);
    },
    cycleLoop: () => {
      if (!loop) {
        setLoop({ start: position, end: null });
        announce(`Loop from ${chapterTime(position)}`);
      } else if (loop.end === null && position > loop.start) {
        setLoop({ ...loop, end: position });
        announce(`Loop to ${chapterTime(position)}`);
      } else {
        setLoop(null);
        announce("Loop off");
      }
    },
    toggleStats: () => setStats(!stats),
    toggleShortcuts: () => setPanel(panel === "shortcuts" ? null : "shortcuts"),
    closePanel,
  });
  usePlayerGestures(element, {
    togglePlay: () => void toggle().catch(onError),
    toggleFullscreen: () => {
      if (document.fullscreenEnabled) void toggleFullscreen().catch(onError);
    },
    seekBy,
    closePanel,
    holdSpeed,
    changeVolume,
  });
  const panelButton = (name: Exclude<Panel, null>, icon: IconName, label: string) => (
    <ControlButton
      icon={icon}
      label={label}
      expanded={panel === name}
      onClick={() => setPanel(panel === name ? null : name)}
    />
  );
  const panelContents: Record<Exclude<Panel, null>, { title: string; content: ReactNode }> = {
    tracks: {
      title: "Audio and subtitles",
      content: source && current && (
        <PlayerTrackMenu
          source={source}
          session={current}
          ready={ready && !switching}
          preferences={preferences}
          subtitleDelay={subtitleDelay}
          localSubtitle={localSubtitle}
          onPreferences={onPreferences}
          onAudio={onAudio}
          onSubtitle={onSubtitle}
          onLoadSubtitle={(file) => void onLoadSubtitle(file).catch(onError)}
          onSubtitleDelay={onSubtitleDelay}
          onShowLines={() => setPanel("lines")}
        />
      ),
    },
    lines: {
      title: "Subtitle lines",
      content: (
        <PlayerTranscript
          element={element}
          position={position}
          timeline={timeline}
          subtitleDelay={subtitleDelay}
          onSeek={(target) => void onSeek(target).catch(onError)}
        />
      ),
    },
    chapters: {
      title: "Chapters",
      content: (
        <ol className="player-chapters">
          {chapters.map((entry) => (
            <li key={entry.index}>
              <button
                aria-current={entry.index === chapter?.index ? "true" : undefined}
                disabled={!ready}
                onClick={() => {
                  void onSeek(entry.start).catch(onError);
                  setPanel(null);
                }}
              >
                <span>{entry.title || `Chapter ${entry.index + 1}`}</span>
                <time>{chapterTime(entry.start)}</time>
              </button>
            </li>
          ))}
        </ol>
      ),
    },
    settings: {
      title: "Settings",
      content: source && current && (
        <PlayerSettingsMenu
          files={files}
          source={source}
          session={current}
          ready={ready && !switching}
          rate={state.rate}
          quality={quality}
          preferences={preferences}
          queued={Boolean(onNext)}
          sleepTimer={sleepTimer}
          ambient={ambient}
          onRate={setRate}
          onQuality={onQuality}
          onVideo={onVideo}
          onVersion={onVersion}
          onPreferences={onPreferences}
          onSaveFrame={saveFrame}
          onStats={() => {
            setStats(!stats);
            setPanel(null);
          }}
          onShortcuts={() => setPanel("shortcuts")}
        />
      ),
    },
    follow: {
      title: "Follow pointer",
      content: follow && <PointerFollowSettings value={follow} onChange={onFollow} />,
    },
    shortcuts: { title: "Keyboard shortcuts", content: <PlayerShortcuts /> },
  };
  const creditsRoll =
    Boolean(onNext) &&
    (segment?.kind === "credits" || (duration > 60 && duration - position < 30 && position > 0));
  const skip = creditsRoll ? null : skipLabel(segment, duration);
  return (
    <>
      {flash && (
        <output className="player-flash" aria-live="polite">
          {flash}
        </output>
      )}
      {stats && current && (
        <PlayerStats
          session={current}
          source={source}
          measurements={{
            width: state.width,
            height: state.height,
            buffered: state.buffered,
            dropped: state.dropped,
            frames: state.frames,
            bandwidth,
          }}
          onClose={() => setStats(false)}
        />
      )}
      {ready && !panel && (restartOffer === "shown" || skip || creditsRoll) && (
        <div className="player-floating-actions">
          {restartOffer === "shown" && (
            <button
              className="player-restart"
              onClick={() => {
                setRestartOffer("over");
                void onSeek(0).catch(onError);
              }}
            >
              Start over
            </button>
          )}
          {skip && segment && (
            <button onClick={() => void onSeek(segment.end).catch(onError)}>{skip}</button>
          )}
          {creditsRoll && (
            <button className="player-up-next" onClick={onNext}>
              Up next
              {upNext && <small>{upNext}</small>}
            </button>
          )}
        </div>
      )}
      <div className="playback-console">
        {panel && (
          <section
            ref={panelElement}
            className="player-panel"
            data-panel={panel}
            aria-label={panelContents[panel].title}
          >
            <header>
              <h2>{panelContents[panel].title}</h2>
              <ControlButton
                icon="close"
                label={`Close ${panelContents[panel].title.toLowerCase()}`}
                onClick={() => setPanel(null)}
              />
            </header>
            {panelContents[panel].content}
          </section>
        )}
        <PlayerTimeline
          position={position}
          buffered={state.bufferedEnd + timeline}
          duration={duration}
          chapters={chapters}
          loop={loop}
          previewUrl={session?.previewUrl}
          disabled={!ready || !duration}
          goingToTime={goingToTime}
          onGoToTime={setGoingToTime}
          onSeek={(target) => void onSeek(target).catch(onError)}
        />
        <div className="player-actions">
          <div className="player-transport">
            {onPrevious && (
              <ControlButton
                icon="skipBack"
                label={`Previous ${queueLabel}`}
                className="player-queue-button"
                onClick={onPrevious}
              />
            )}
            <ControlButton
              icon="replay"
              label="Back 10 seconds"
              disabled={!ready}
              onClick={() => seekBy(-10)}
            />
            <ControlButton
              icon={state.paused ? "play" : "pause"}
              label={state.paused ? "Play" : "Pause"}
              className="player-toggle"
              filled
              disabled={!ready}
              onClick={() => void toggle().catch(onError)}
            />
            <ControlButton
              icon="forward"
              label="Forward 10 seconds"
              disabled={!ready}
              onClick={() => seekBy(10)}
            />
            {onNext && (
              <ControlButton
                icon="skipForward"
                label={`Next ${queueLabel}`}
                className="player-queue-button"
                onClick={onNext}
              />
            )}
          </div>
          <div className="player-sound">
            <ControlButton
              icon={state.muted || state.volume === 0 ? "volumeMuted" : "volume"}
              label={state.muted ? "Unmute" : "Mute"}
              disabled={!ready}
              onClick={() => {
                if (element.current) element.current.muted = !element.current.muted;
              }}
            />
            <input
              className="player-volume"
              aria-label="Volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={state.muted ? 0 : state.volume}
              disabled={!ready}
              onChange={(event) => {
                if (element.current) {
                  element.current.volume = Number(event.target.value);
                  element.current.muted = false;
                }
              }}
            />
          </div>
          {state.waiting && ready && (
            <span className="player-buffering" role="status">
              Buffering…
            </span>
          )}
          <div className="player-tools">
            {chapters.length > 1 && panelButton("chapters", "chapters", "Chapters")}
            {panelButton("tracks", "captions", "Audio and subtitles")}
            {follow && (
              <ControlButton
                icon="pointer"
                label="Follow pointer"
                pressed={follow.video || follow.subtitles}
                expanded={panel === "follow"}
                onClick={() => setPanel(panel === "follow" ? null : "follow")}
              />
            )}
            {panelButton("settings", "settings", "Settings")}
            {document.pictureInPictureEnabled && (
              <ControlButton
                icon="pictureInPicture"
                label="Picture in picture"
                className="player-pip"
                disabled={!ready}
                onClick={() => void togglePictureInPicture().catch(onError)}
              />
            )}
            {document.fullscreenEnabled && (
              <ControlButton
                icon={fullscreen ? "fullscreenExit" : "fullscreen"}
                label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                onClick={() => void toggleFullscreen().catch(onError)}
              />
            )}
          </div>
        </div>
      </div>
    </>
  );
}
