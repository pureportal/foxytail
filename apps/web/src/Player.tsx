import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ApiError, type Api } from "@foxytail/sdk";
import type { Item, PlaybackSession, FileTracks, Track } from "@foxytail/contracts";
import type shaka from "shaka-player";
import { isWindows, invoke } from "./native";
import { startWindowsPlayback, type NativeSnapshot } from "./windowsPlayback";
import { subtitlePreparationLimit, waitForPlaybackAsset } from "./playbackAssets";
import {
  preferredTracks,
  qualityLimit,
  type LyricsView,
  type SleepTimer,
  type QualityOption,
} from "@foxytail/features";
import { MusicDock } from "./MusicDock";
import { Spinner } from "./Spinner";
import { PlayerSurface } from "./PlayerSurface";
import { capabilities } from "./playbackCapabilities";
import { PlayerControls } from "./PlayerControls";
import { SubtitleOverlay } from "./SubtitleOverlay";
import { subtitleFileToVtt } from "./subtitleFiles";
import { usePlayerAudio } from "./usePlayerAudio";
import type { SubtitleChoice } from "./PlayerTrackMenu";
import {
  bufferConfiguration,
  pictureFilter,
  readPlaybackRate,
  readPlayerPreferences,
  readTitleTracks,
  rememberTitleTracks,
  savedSubtitleDelay,
  savePlayerPreferences,
  type PlayerPreferences,
  type TitleTracks,
} from "./playerPreferences";
import "./player.css";

type Conversion = "audio" | "video";

type Selection = {
  file_id?: string;
  expected_fingerprint?: string;
  video_track?: number;
  audio_track?: number;
  subtitle_track?: number;
  subtitle_file_id?: string;
  tracks_chosen?: boolean;
  conversion?: Conversion;
  quality?: QualityOption | null;
};

function requestedQuality(
  selection: Selection,
  file: FileTracks | undefined,
  preferences: PlayerPreferences,
) {
  if (selection.quality !== undefined) return selection.quality;
  const video = file?.tracks.find((track) => track.kind === "video");
  return qualityLimit(video, preferences.maxQuality);
}

export function Player({
  api,
  item,
  onClose,
  onError,
  onDismissError,
  onHide,
  error,
  onEnded,
  onNext,
  onPrevious,
  onSession,
  file,
  lyrics,
  sleepTimer,
  upNext,
}: {
  api: Api;
  item: Item;
  onClose: () => void;
  onError: (error: unknown) => void;
  onDismissError: () => void;
  onHide: () => void;
  error: string;
  onEnded?: () => Promise<void>;
  onNext?: () => Promise<void>;
  onPrevious?: () => Promise<void>;
  onSession?: (session: string) => Promise<void>;
  file?: { id: string; fingerprint: string } | null;
  lyrics?: LyricsView;
  sleepTimer?: SleepTimer;
  upNext?: string;
}) {
  const element = useRef<HTMLMediaElement | null>(null);
  const adaptivePlayer = useRef<shaka.Player | null>(null);
  const [preferences, setPreferences] = useState(readPlayerPreferences);
  const preferencesRef = useRef(preferences);
  const playbackState = useRef({
    paused: false,
    rate: item.kind === "music" ? 1 : readPlaybackRate(),
    volume: preferences.volume,
    muted: preferences.muted,
  });
  function changePreferences(next: PlayerPreferences) {
    preferencesRef.current = next;
    setPreferences(next);
    adaptivePlayer.current?.configure(bufferConfiguration(next));
    try {
      savePlayerPreferences(next);
    } catch {
      onError(new Error("Player settings could not be saved on this device."));
    }
  }
  const [session, setSession] = useState<PlaybackSession | null>(null);
  const [files, setFiles] = useState<FileTracks[]>([]);
  const [selection, setSelection] = useState<Selection>({});
  const [subtitleDelay, setSubtitleDelay] = useState(() =>
    item.protected ? 0 : savedSubtitleDelay(readTitleTracks(item.id)),
  );
  const [localSubtitle, setLocalSubtitle] = useState<{ name: string; url: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [nativeState, setNativeState] = useState<NativeSnapshot | null>(null);
  const [engine, setEngine] = useState<"native" | "html">(
    isWindows() && item.kind === "music" ? "native" : "html",
  );
  const [engineReason, setEngineReason] = useState("");
  const [subtitleStatus, setSubtitleStatus] = useState<"preparing" | "unavailable" | null>(null);
  const revision = useRef(item.revision ?? 0);
  const sequence = useRef(0);
  const saving = useRef<Promise<void> | null>(null);
  const transitioning = useRef(false);
  const completed = useRef(false);
  const resumePosition = useRef(item.position ?? 0);
  const retiredSession = useRef<string | null>(null);
  const activeSession = useRef<string | null>(null);
  const failRenewal = useEffectEvent((id: string, error: unknown) => {
    if (activeSession.current !== id) return;
    onError(error);
    onClose();
  });
  const recoverStream = useEffectEvent((failure: Error) => recover(failure));
  const videoPlayback = item.kind !== "music";
  usePlayerAudio(
    element,
    videoPlayback && preferences.nightMode,
    videoPlayback ? preferences.volumeBoost : 100,
    onError,
  );
  const titleKey = item.series_id ?? item.id;
  useEffect(() => {
    let disposed = false;
    const playbackApi = api.sessionClient();
    let active: PlaybackSession | null = null;
    let adaptive: shaka.Player | null = null;
    let text: HTMLTrackElement | null = null;
    const controller = new AbortController();
    const video = element.current!;
    async function load() {
      const available = await playbackApi.request<FileTracks[]>(`/api/v1/items/${item.id}/tracks`);
      const source =
        available.find((candidate) => candidate.file_id === (selection.file_id ?? file?.id)) ??
        available[0];
      const { supported, conversion } = await capabilities(video, source);
      if (disposed) return;
      setFiles(available);
      const remembered = item.protected ? undefined : readTitleTracks(titleKey);
      const automatic =
        item.kind === "music" || selection.tracks_chosen || !source
          ? {}
          : preferredTracks(source, {
              ...preferencesRef.current,
              ...remembered,
              forcedSubtitles:
                preferencesRef.current.forcedSubtitles && remembered?.subtitleLanguage !== "",
            });
      const quality = requestedQuality(
        selection,
        item.kind === "music" ? undefined : source,
        preferencesRef.current,
      );
      const chosenFile = selection.file_id ?? file?.id;
      const fixedFile = chosenFile ?? (Object.keys(automatic).length ? source?.file_id : undefined);
      active = await playbackApi.request<PlaybackSession>("/api/v1/playback/sessions", "POST", {
        item_id: item.id,
        capabilities: quality
          ? {
              ...supported,
              max_width: quality.max_width,
              max_height: quality.max_height,
              max_bitrate: quality.max_bitrate,
            }
          : supported,
        conversion: selection.conversion ?? conversion,
        ...(fixedFile ? { file_id: fixedFile } : {}),
        ...(selection.expected_fingerprint || file
          ? { expected_fingerprint: selection.expected_fingerprint ?? file?.fingerprint }
          : {}),
        ...automatic,
        ...(selection.video_track != null ? { video_track: selection.video_track } : {}),
        ...(selection.audio_track != null ? { audio_track: selection.audio_track } : {}),
        ...(selection.subtitle_track != null ? { subtitle_track: selection.subtitle_track } : {}),
        ...(selection.subtitle_file_id ? { subtitle_file_id: selection.subtitle_file_id } : {}),
        ...(resumePosition.current > 0 ? { start_position: resumePosition.current } : {}),
      });
      if (
        available.find((file) => file.file_id === active!.file_id)?.fingerprint !==
        active.source_fingerprint
      ) {
        await playbackApi.request(`/api/v1/playback/sessions/${active.session_id}`, "DELETE");
        active = null;
        throw new ApiError("source_changed", 409);
      }
      if (disposed) {
        await playbackApi.request(`/api/v1/playback/sessions/${active.session_id}`, "DELETE");
        return;
      }
      await onSession?.(active.session_id);
      if (disposed) return;
      activeSession.current = active.session_id;
      setSession(active);
      if (active.plan.delivery === "hls-fmp4")
        await waitForPlaybackAsset(active.media_url, controller.signal);
      if (disposed) return;
      if (isWindows() && item.kind === "music") {
        const startup = await startWindowsPlayback(
          invoke,
          {
            origin: api.origin,
            mediaUrl: active.media_url,
            sessionId: active.session_id,
            position: resumePosition.current,
          },
          () => disposed,
        );
        if (!startup) return;
        if (startup.engine === "native") {
          setNativeState(startup.snapshot);
          setReady(true);
          return;
        }
        setEngine("html");
        setEngineReason(startup.reason);
      } else setEngine("html");
      const startAt = Math.max(0, resumePosition.current - (active.plan.start_position ?? 0));
      if (active.plan.delivery === "hls-fmp4") {
        const { default: shaka } = await import("shaka-player");
        if (disposed) return;
        shaka.polyfill.installAll();
        adaptive = new shaka.Player();
        adaptivePlayer.current = adaptive;
        adaptive.configure(bufferConfiguration(preferencesRef.current));
        adaptive.addEventListener("error", (event: Event) => {
          const detail = (event as Event & { detail: shaka.util.Error }).detail;
          if (!disposed && detail.severity === shaka.util.Error.Severity.CRITICAL)
            recoverStream(
              new Error(`Streaming failed (${detail.code}). Close the player and try again.`),
            );
        });
        await adaptive.attach(video);
        if (disposed) {
          await adaptive.destroy();
          return;
        }
        try {
          await adaptive.load(active.media_url, startAt);
        } catch (error) {
          if (disposed) return;
          const code = error instanceof shaka.util.Error ? error.code : "unknown";
          recoverStream(new Error(`Streaming failed (${code}). Close the player and try again.`));
          return;
        }
        if (disposed) {
          await adaptive.destroy();
          return;
        }
      } else {
        video.src = active.media_url;
        video.currentTime = startAt;
      }
      if (active.subtitle_url) {
        const file = available.find((file) => file.file_id === active!.file_id);
        const selected = active.plan.subtitle_file_id
          ? file?.sidecars.find((track) => track.id === active!.plan.subtitle_file_id)
          : file?.tracks.find((track) => track.index === active!.plan.subtitle_track);
        const subtitleUrl = active.subtitle_url;
        setSubtitleStatus("preparing");
        void waitForPlaybackAsset(subtitleUrl, controller.signal, subtitlePreparationLimit)
          .then(() => {
            if (disposed) return;
            text = document.createElement("track");
            text.kind = "subtitles";
            text.label = selected?.title || selected?.language || "Subtitles";
            text.srclang = selected?.language ?? "und";
            text.src = subtitleUrl;
            text.addEventListener(
              "load",
              () => {
                if (!disposed) setSubtitleStatus(text?.track.cues?.length ? null : "unavailable");
              },
              { once: true },
            );
            text.addEventListener(
              "error",
              () => {
                if (!disposed) setSubtitleStatus("unavailable");
              },
              { once: true },
            );
            video.append(text);
            text.track.mode = "hidden";
          })
          .catch(() => {
            if (!disposed) setSubtitleStatus("unavailable");
          });
      } else setSubtitleStatus(null);
      if ("mediaSession" in navigator && !item.protected) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: item.title,
          artist: String(item.metadata.artist ?? ""),
          album: String(item.metadata.album ?? ""),
        });
      }
      try {
        if (adaptive) adaptive.trickPlay(playbackState.current.rate);
        else video.playbackRate = playbackState.current.rate;
        video.volume = playbackState.current.volume;
        video.muted = playbackState.current.muted;
        if (!playbackState.current.paused) await video.play();
      } catch (error) {
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          video.pause();
        } else if (error instanceof DOMException && error.name === "NotSupportedError") {
          return;
        } else if (
          !(error instanceof DOMException && error.name === "AbortError" && video.paused)
        ) {
          throw error;
        }
      }
      if (!disposed) setReady(true);
    }
    void load().catch((error) => {
      if (!disposed) onError(error);
    });
    return () => {
      disposed = true;
      if (activeSession.current === active?.session_id) activeSession.current = null;
      controller.abort();
      text?.remove();
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (isWindows() && item.kind === "music" && active)
        void invoke("control_player", { action: "stop", sessionId: active.session_id }).catch(
          onError,
        );
      if (adaptivePlayer.current === adaptive) adaptivePlayer.current = null;
      if (adaptive) void adaptive.destroy();
      if (active && retiredSession.current !== active.session_id)
        void playbackApi
          .request(`/api/v1/playback/sessions/${active.session_id}`, "DELETE", undefined, {
            keepalive: true,
          })
          .catch((error) => {
            if (!(error instanceof ApiError) || error.status !== 401) onError(error);
          });
      if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
    };
  }, [api, item, onError, onSession, selection, file]);
  function currentPosition() {
    return (element.current?.currentTime ?? 0) + (session?.plan.start_position ?? 0);
  }
  async function switchSession(change: Selection, position?: number) {
    if (!session || transitioning.current) return;
    transitioning.current = true;
    setReady(false);
    try {
      await save();
      const media = element.current;
      if (media && engine === "html" && ready)
        playbackState.current = {
          paused: media.paused,
          rate: adaptivePlayer.current?.getPlaybackRate() ?? media.playbackRate,
          volume: media.volume,
          muted: media.muted,
        };
      const snapshot =
        engine === "native"
          ? await invoke<NativeSnapshot>("player_snapshot", { sessionId: session.session_id })
          : null;
      resumePosition.current =
        position ?? snapshot?.position ?? (ready ? currentPosition() : resumePosition.current);
      await api.request(`/api/v1/playback/sessions/${session.session_id}`, "DELETE");
      retiredSession.current = session.session_id;
      sequence.current = 0;
      completed.current = false;
      setNativeState(null);
      setSession(null);
      setSelection({
        ...selection,
        file_id: session.file_id,
        expected_fingerprint: session.source_fingerprint,
        tracks_chosen: true,
        video_track: session.plan.video_track ?? undefined,
        audio_track: session.plan.audio_track ?? undefined,
        subtitle_track: session.plan.subtitle_track ?? undefined,
        subtitle_file_id: session.plan.subtitle_file_id ?? undefined,
        ...change,
      });
    } catch (error) {
      setReady(true);
      onError(error);
    } finally {
      transitioning.current = false;
    }
  }
  function recover(failure: Error) {
    const mode = session?.plan.mode;
    if (!session || transitioning.current) return;
    onDismissError();
    if (mode === "direct" || mode === "remux") void switchSession({ conversion: "audio" });
    else if (mode === "audio-transcode") void switchSession({ conversion: "video" });
    else onError(failure);
  }
  function rememberTracks(choice: TitleTracks) {
    if (item.protected) return;
    try {
      rememberTitleTracks(titleKey, choice);
    } catch (error) {
      onError(error);
    }
  }
  function rememberSubtitleDelay(milliseconds: number) {
    if (item.protected) return;
    try {
      rememberTitleTracks(item.id, { subtitleDelay: milliseconds });
    } catch (error) {
      onError(error);
    }
  }
  function changeSubtitleDelay(milliseconds: number) {
    setSubtitleDelay(milliseconds);
    if (!localSubtitle) rememberSubtitleDelay(milliseconds);
  }
  useEffect(() => {
    const video = element.current;
    if (!video || !localSubtitle) return;
    const text = document.createElement("track");
    text.kind = "subtitles";
    text.label = localSubtitle.name;
    text.src = localSubtitle.url;
    video.append(text);
    text.track.mode = "hidden";
    return () => {
      text.remove();
      URL.revokeObjectURL(localSubtitle.url);
    };
  }, [localSubtitle]);
  async function loadSubtitle(file: File) {
    const vtt = subtitleFileToVtt(file.name, new Uint8Array(await file.arrayBuffer()));
    setSubtitleDelay(0);
    setLocalSubtitle({
      name: file.name,
      url: URL.createObjectURL(new Blob([vtt], { type: "text/vtt" })),
    });
    if (session?.plan.subtitle_track != null || session?.plan.subtitle_file_id)
      await switchSession({ subtitle_track: undefined, subtitle_file_id: undefined });
  }
  function chooseAudio(track: Track) {
    const audioLanguage = track.language ?? "";
    changePreferences({ ...preferencesRef.current, audioLanguage });
    rememberTracks({ audioLanguage });
    void switchSession({ audio_track: track.index });
  }
  function chooseSubtitle(choice: SubtitleChoice) {
    const serverSubtitle =
      session?.plan.subtitle_track != null || Boolean(session?.plan.subtitle_file_id);
    const localOnly = Boolean(localSubtitle) && !serverSubtitle;
    setLocalSubtitle(null);
    if (!choice && localOnly) return;
    const language = choice?.track?.language ?? choice?.sidecar?.language ?? "";
    changePreferences({ ...preferencesRef.current, subtitleLanguage: language });
    rememberTracks({ subtitleLanguage: language });
    setSubtitleDelay(0);
    rememberSubtitleDelay(0);
    void switchSession({
      subtitle_track: choice?.track?.index,
      subtitle_file_id: choice?.sidecar?.id,
    });
  }
  function chooseVersion(id: string) {
    const version = files.find((candidate) => candidate.file_id === id);
    if (!version) return;
    setSubtitleDelay(0);
    rememberSubtitleDelay(0);
    void switchSession({
      file_id: id,
      expected_fingerprint: version.fingerprint,
      tracks_chosen: false,
      video_track: undefined,
      audio_track: undefined,
      subtitle_track: undefined,
      subtitle_file_id: undefined,
    });
  }
  function retry() {
    onDismissError();
    setReady(false);
    setSession(null);
    setSelection({ ...selection });
  }
  async function persistProgress() {
    const video = element.current;
    if (!ready || !session || !video || activeSession.current !== session.session_id) return;
    const state =
      engine === "native"
        ? await invoke<NativeSnapshot>("player_snapshot", { sessionId: session.session_id })
        : { position: currentPosition(), duration: session.plan.duration };
    if (
      state.position === null ||
      state.duration === null ||
      !Number.isFinite(state.duration) ||
      state.duration <= 0
    )
      return;
    const result = await api.request<{ revision: number }>(
      `/api/v1/playback/sessions/${session.session_id}/progress`,
      "POST",
      {
        position: state.position,
        duration: state.duration,
        sequence: ++sequence.current,
        revision: revision.current,
      },
    );
    revision.current = result.revision;
  }
  function save() {
    if (!saving.current)
      saving.current = persistProgress().finally(() => {
        saving.current = null;
      });
    return saving.current;
  }
  useEffect(() => {
    if (!sleepTimer || !ready || !session) return;
    let disposed = false;
    const detach = sleepTimer.bind(() => {
      const pause =
        engine === "native"
          ? invoke("control_player", { action: "pause", sessionId: session.session_id })
          : Promise.resolve(element.current?.pause());
      void pause
        .then(() => {
          if (!disposed) return save();
        })
        .catch((error) => {
          if (!disposed) onError(error);
        });
      return !transitioning.current;
    });
    const check = () => sleepTimer.check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      disposed = true;
      detach();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [sleepTimer, ready, session, engine, onError]);
  async function seek(position: number) {
    if (!ready || !session || transitioning.current) return;
    const duration = engine === "native" ? nativeState?.duration : session.plan.duration;
    if (duration == null || !Number.isFinite(duration)) return;
    const target = Math.max(0, Math.min(duration, position));
    if (engine === "native") {
      await invoke("control_player", {
        action: "seek",
        position: target,
        sessionId: session.session_id,
      });
      return;
    }
    const media = element.current;
    if (!media) return;
    const adaptive = adaptivePlayer.current;
    if (!adaptive) {
      media.currentTime = target;
      return;
    }
    const relative = target - (session.plan.start_position ?? 0);
    const range = adaptive.seekRange();
    if (relative < range.start - 0.5 || relative > range.end + 0.5) await switchSession({}, target);
    else media.currentTime = relative;
  }
  async function finish(action?: () => Promise<void>) {
    if (transitioning.current) return;
    transitioning.current = true;
    try {
      if (saving.current) await saving.current;
      await save();
      await action?.();
    } catch (error) {
      onError(error);
    } finally {
      transitioning.current = false;
    }
  }
  useEffect(() => {
    const timer = setInterval(() => void save().catch(onError), 10000);
    return () => clearInterval(timer);
  });
  useEffect(() => {
    if (!ready || item.protected || !session || !("mediaSession" in navigator)) return;
    const media = element.current!;
    const control = async (action: "play" | "pause") => {
      if (action === "play") sleepTimer?.resume();
      if (engine === "native")
        await invoke("control_player", { action, sessionId: session.session_id });
      else if (action === "play") await media.play();
      else media.pause();
    };
    const position = () => (engine === "native" ? (nativeState?.position ?? 0) : currentPosition());
    const actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
      play: () => void control("play").catch(onError),
      pause: () => void control("pause").then(save).catch(onError),
      seekto: (details) => {
        if (details.seekTime != null) void seek(details.seekTime).catch(onError);
      },
      seekbackward: (details) => void seek(position() - (details.seekOffset ?? 10)).catch(onError),
      seekforward: (details) => void seek(position() + (details.seekOffset ?? 10)).catch(onError),
      stop: () => void save().catch(onError).finally(onClose),
      ...(onPrevious ? { previoustrack: () => void finish(onPrevious) } : {}),
      ...(onNext ? { nexttrack: () => void finish(onNext) } : {}),
    };
    const installed: MediaSessionAction[] = [];
    for (const [action, handler] of Object.entries(actions)) {
      try {
        navigator.mediaSession.setActionHandler(action as MediaSessionAction, handler);
        installed.push(action as MediaSessionAction);
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== "NotSupportedError") onError(error);
      }
    }
    return () => {
      for (const action of installed) navigator.mediaSession.setActionHandler(action, null);
    };
  }, [
    ready,
    engine,
    session,
    item.protected,
    nativeState,
    onNext,
    onPrevious,
    onClose,
    onError,
    sleepTimer,
  ]);
  useEffect(() => {
    if (!session) return;
    let disposed = false;
    let renewing = false;
    const id = session.session_id;
    const timer = setInterval(
      () => {
        if (renewing || activeSession.current !== id) return;
        renewing = true;
        void api
          .request(`/api/v1/playback/sessions/${id}/renew`, "POST")
          .catch((error) => {
            if (!disposed) failRenewal(id, error);
          })
          .finally(() => {
            renewing = false;
          });
      },
      5 * 60 * 1000,
    );
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [api, session]);
  useEffect(() => {
    if (engine !== "native" || !ready || !session) return;
    let disposed = false;
    let querying = false;
    const timer = setInterval(() => {
      if (querying) return;
      querying = true;
      void invoke<NativeSnapshot>("player_snapshot", { sessionId: session.session_id })
        .then((state) => {
          if (!disposed) {
            setNativeState(state);
            if (state.ended && !completed.current) {
              completed.current = true;
              void finish(onEnded);
            }
          }
        })
        .catch((error) => {
          if (!disposed) onError(error);
        })
        .finally(() => {
          querying = false;
        });
    }, 1000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [engine, ready, session, onError]);
  const source = files.find((candidate) => candidate.file_id === session?.file_id);
  const close = () => void save().catch(onError).finally(onClose);
  const mediaFailed = (media: HTMLMediaElement) => {
    const code = media.error?.code;
    const failure = new Error("Playback failed. Close the player and try again.");
    if (code === MediaError.MEDIA_ERR_DECODE || code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED)
      recover(failure);
    else if (code !== MediaError.MEDIA_ERR_ABORTED) onError(failure);
  };
  if (item.kind === "music")
    return (
      <MusicDock
        element={element}
        item={item}
        session={session}
        source={source}
        ready={ready}
        engine={engine}
        engineReason={engineReason}
        nativeState={nativeState}
        error={error}
        lyrics={lyrics}
        sleepTimer={sleepTimer}
        onSeek={seek}
        onClose={close}
        onError={onError}
        onHide={onHide}
        onSave={() => void save().catch(onError)}
        onMediaFailed={mediaFailed}
        onEnded={() => void finish(onEnded)}
        onNext={onNext && (() => void finish(onNext))}
        onPrevious={onPrevious && (() => void finish(onPrevious))}
        transitioning={transitioning}
      />
    );
  return (
    <PlayerSurface
      title={item.title}
      element={element}
      keepControlsVisible={!ready || Boolean(error)}
      onClose={close}
    >
      <div className={`player-viewport player-fit-${preferences.fit}`}>
        <video
          ref={(node) => {
            element.current = node;
          }}
          playsInline
          crossOrigin="anonymous"
          style={{ filter: pictureFilter(preferences) }}
          onPlay={() => {
            if (ready) sleepTimer?.resume();
            sleepTimer?.check();
          }}
          onPause={() => {
            if (!transitioning.current) void save().catch(onError);
          }}
          onVolumeChange={(event) => {
            const { volume, muted } = event.currentTarget;
            const saved = preferencesRef.current;
            if (ready && (saved.volume !== volume || saved.muted !== muted))
              changePreferences({ ...saved, volume, muted });
          }}
          onEnded={() => {
            if (preferences.autoplayNext || !onNext) void finish(onEnded);
            else void save().catch(onError);
          }}
          onError={(event) => mediaFailed(event.currentTarget)}
        />
        <SubtitleOverlay
          element={element}
          preferences={preferences}
          shift={subtitleDelay / 1000 - (session?.plan.start_position ?? 0)}
        />
      </div>
      <div className="player-feedback">
        {subtitleStatus && (
          <p className="player-subtitle-status" role="status">
            {subtitleStatus === "preparing"
              ? "Preparing subtitles…"
              : "This subtitle is unavailable."}
          </p>
        )}
        {item.protected && <button onClick={onHide}>Hide protected libraries</button>}
        {error && (
          <div className="player-error" role="alert">
            <p>{error}</p>
            <button onClick={retry}>Try again</button>
          </div>
        )}
        {!ready && !error && <Spinner label="Loading playback" />}
      </div>
      {engine === "html" && (
        <PlayerControls
          title={item.title}
          element={element}
          adaptive={adaptivePlayer}
          session={session}
          files={files}
          source={source}
          ready={ready}
          preferences={preferences}
          quality={requestedQuality(selection, source, preferences)}
          subtitleDelay={subtitleDelay}
          localSubtitle={localSubtitle?.name ?? null}
          resumed={(item.position ?? 0) > 0}
          queueLabel="episode"
          upNext={upNext}
          sleepTimer={sleepTimer}
          onPreferences={changePreferences}
          onSeek={seek}
          onError={onError}
          onAudio={chooseAudio}
          onSubtitle={chooseSubtitle}
          onLoadSubtitle={loadSubtitle}
          onVideo={(video_track) => void switchSession({ video_track })}
          onVersion={chooseVersion}
          onQuality={(quality) => void switchSession({ quality })}
          onSubtitleDelay={changeSubtitleDelay}
          onNext={onNext && (() => void finish(onNext))}
          onPrevious={onPrevious && (() => void finish(onPrevious))}
        />
      )}
    </PlayerSurface>
  );
}
