import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { ApiError, item_languages_remember, type Api } from "@foxytail/sdk";
import type { Item, PlaybackSession, FileTracks, Track } from "@foxytail/contracts";
import type shaka from "shaka-player";
import { isWindows, invoke } from "./native";
import { startWindowsPlayback, type NativeSnapshot } from "./windowsPlayback";
import { waitForPlaybackAsset } from "./playbackAssets";
import { PlaybackTelemetry } from "./playbackTelemetry";
import {
  holdFrame,
  openPlaybackSession,
  requestedQuality,
  type PreparedSession,
  type Selection,
} from "./playbackSession";
import { message, type LyricsView, type SleepTimer } from "@foxytail/features";
import { usePlaybackProgress } from "./usePlaybackProgress";
import { MusicDock } from "./MusicDock";
import { Spinner } from "./Spinner";
import { PlayerSurface } from "./PlayerSurface";
import { PlayerControls } from "./PlayerControls";
import { SubtitleOverlay } from "./SubtitleOverlay";
import { PointerFollower } from "./PointerFollower";
import { readPointerFollow, savePointerFollow, type PointerFollow } from "./pointerFollow";
import { subtitleFileToVtt } from "./subtitleFiles";
import { usePlayerAudio } from "./usePlayerAudio";
import type { SubtitleChoice } from "./PlayerTrackMenu";
import { languageChoiceEvent } from "./RememberedLanguages";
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
} from "./playerPreferences";
import "./player.css";

const RECONNECT_ATTEMPTS = 3;
const RECONNECT_WINDOW_MS = 120_000;

export function Player({
  api,
  item,
  onClose,
  onError,
  onHide,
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
  onHide: () => void;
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
  const [failure, setFailure] = useState<{ text: string; background: boolean } | null>(null);
  const fail = useCallback(
    (error: unknown) => setFailure({ text: message(error), background: false }),
    [],
  );
  const dismissFailure = () => setFailure(null);
  const progressFailed = (error: unknown) => setFailure({ text: message(error), background: true });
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
      fail(new Error("Player settings could not be saved on this device."));
    }
  }
  const [follow, setFollow] = useState(readPointerFollow);
  function changeFollow(next: PointerFollow) {
    setFollow(next);
    try {
      savePointerFollow(next);
    } catch {
      fail(new Error("Player settings could not be saved on this device."));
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
  const transitioning = useRef(false);
  const reconnects = useRef<number[]>([]);
  const completed = useRef(false);
  const resumePosition = useRef(item.position ?? 0);
  const preparedSession = useRef<PreparedSession | null>(null);
  const pendingSwitch = useRef<AbortController | null>(null);
  const filesRef = useRef<FileTracks[]>([]);
  const [switching, setSwitching] = useState(false);
  const activeSession = useRef<string | null>(null);
  const telemetry = useRef<PlaybackTelemetry | null>(null);
  const seekTarget = useRef<number | null>(null);
  const [seekingTo, setSeekingTo] = useState<number | null>(null);
  const seekSwitch = useRef(false);
  const closed = useRef(false);
  const failRenewal = useEffectEvent((id: string, error: unknown) => {
    if (activeSession.current !== id) return;
    onError(error);
    onClose();
  });
  const recoverStream = useEffectEvent((failure: Error) => recover(failure));
  const reconnectStream = useEffectEvent((failure: Error) => reconnect(failure));
  const videoPlayback = item.kind !== "music";
  usePlayerAudio(
    element,
    videoPlayback && preferences.nightMode,
    videoPlayback ? preferences.volumeBoost : 100,
    fail,
  );
  useEffect(() => {
    let disposed = false;
    const playbackApi = api.sessionClient();
    let adaptive: shaka.Player | null = null;
    let collector: PlaybackTelemetry | null = null;
    let text: HTMLTrackElement | null = null;
    const controller = new AbortController();
    const video = element.current!;
    const prepared = preparedSession.current;
    preparedSession.current = null;
    let active: PlaybackSession | null = prepared?.active ?? null;
    async function load() {
      const { active: opened, available } =
        prepared ??
        (await openPlaybackSession({
          client: playbackApi,
          item,
          file,
          selection,
          video,
          preferences: preferencesRef.current,
          position: resumePosition.current,
          known: filesRef.current,
          signal: controller.signal,
          discard: (id) => discardSession(playbackApi, id),
        }));
      active = opened;
      if (disposed) return;
      filesRef.current = available;
      setFiles(available);
      await onSession?.(opened.session_id);
      if (disposed) return;
      activeSession.current = opened.session_id;
      setSession(opened);
      if (isWindows() && item.kind === "music") {
        const startup = await startWindowsPlayback(
          invoke,
          {
            origin: api.origin,
            mediaUrl: opened.media_url,
            sessionId: opened.session_id,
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
      const startAt = Math.max(0, resumePosition.current - (opened.plan.start_position ?? 0));
      if (opened.plan.delivery === "hls-fmp4") {
        const { default: shaka } = await import("shaka-player");
        if (disposed) return;
        shaka.polyfill.installAll();
        adaptive = new shaka.Player();
        adaptivePlayer.current = adaptive;
        adaptive.configure(bufferConfiguration(preferencesRef.current));
        adaptive.addEventListener("error", (event: Event) => {
          const detail = (event as Event & { detail: shaka.util.Error }).detail;
          if (disposed || detail.severity !== shaka.util.Error.Severity.CRITICAL) return;
          const failure = new Error(
            `Streaming failed (${detail.code}). Close the player and try again.`,
          );
          if (detail.category === shaka.util.Error.Category.NETWORK) reconnectStream(failure);
          else recoverStream(failure);
        });
        await adaptive.attach(video);
        if (disposed) {
          await adaptive.destroy();
          return;
        }
        try {
          await adaptive.load(opened.media_url, startAt);
        } catch (error) {
          if (disposed) return;
          const code = error instanceof shaka.util.Error ? error.code : "unknown";
          const failure = new Error(`Streaming failed (${code}). Close the player and try again.`);
          if (
            error instanceof shaka.util.Error &&
            error.category === shaka.util.Error.Category.NETWORK
          )
            reconnectStream(failure);
          else recoverStream(failure);
          return;
        }
        if (disposed) {
          await adaptive.destroy();
          return;
        }
      } else {
        video.src = opened.media_url;
        video.currentTime = startAt;
      }
      collector = new PlaybackTelemetry(video, adaptive, opened.session_id);
      telemetry.current = collector;
      if (opened.subtitle_url) {
        const file = available.find((file) => file.file_id === opened.file_id);
        const selected = opened.plan.subtitle_file_id
          ? file?.sidecars.find((track) => track.id === opened.plan.subtitle_file_id)
          : file?.tracks.find((track) => track.index === opened.plan.subtitle_track);
        const subtitleUrl = opened.subtitle_url;
        setSubtitleStatus("preparing");
        void waitForPlaybackAsset(subtitleUrl, controller.signal)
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
      if (!disposed) fail(error);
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
      if (telemetry.current === collector) telemetry.current = null;
      collector?.dispose();
      if (adaptivePlayer.current === adaptive) adaptivePlayer.current = null;
      if (adaptive) void adaptive.destroy();
      if (active) discardSession(playbackApi, active.session_id);
      if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
    };
  }, [api, item, fail, onSession, selection, file]);
  function currentPosition() {
    return (element.current?.currentTime ?? 0) + (session?.plan.start_position ?? 0);
  }
  function discardSession(client: Api, id: string) {
    void client
      .request(`/api/v1/playback/sessions/${id}`, "DELETE", undefined, { keepalive: true })
      .catch((error) => {
        if (!(error instanceof ApiError) || ![401, 404].includes(error.status)) fail(error);
      });
  }
  async function switchSession(change: Selection, position?: number, resume?: boolean) {
    const media = element.current;
    if (!session || !media || transitioning.current) return;
    transitioning.current = true;
    setSwitching(true);
    const controller = new AbortController();
    pendingSwitch.current = controller;
    const seeking = position !== undefined;
    seekSwitch.current = seeking;
    const resumePlaying = resume ?? !media.paused;
    let switched = false;
    if (seeking) media.pause();
    const next: Selection = {
      ...selection,
      file_id: session.file_id,
      expected_fingerprint: session.source_fingerprint,
      tracks_chosen: true,
      video_track: session.plan.video_track ?? undefined,
      audio_track: session.plan.audio_track ?? undefined,
      subtitle_track: session.plan.subtitle_track ?? undefined,
      subtitle_file_id: session.plan.subtitle_file_id ?? undefined,
      ...change,
    };
    try {
      const snapshot =
        engine === "native"
          ? await invoke<NativeSnapshot>("player_snapshot", { sessionId: session.session_id })
          : null;
      const from =
        position ?? snapshot?.position ?? (ready ? currentPosition() : resumePosition.current);
      const client = api.sessionClient();
      const prepared = await openPlaybackSession({
        client,
        item,
        file,
        selection: next,
        video: media,
        preferences: preferencesRef.current,
        position: from,
        known: files,
        signal: controller.signal,
        discard: (id) => discardSession(client, id),
      });
      await save().catch(progressFailed);
      if (controller.signal.aborted) {
        discardSession(client, prepared.active.session_id);
        return;
      }
      if (engine === "html" && ready)
        playbackState.current = {
          paused: seeking ? !resumePlaying : media.paused,
          rate: adaptivePlayer.current?.getPlaybackRate() ?? media.playbackRate,
          volume: media.volume,
          muted: media.muted,
        };
      resumePosition.current = seeking || !ready || engine === "native" ? from : currentPosition();
      holdFrame(media);
      completed.current = false;
      preparedSession.current = prepared;
      setReady(false);
      setNativeState(null);
      setSession(null);
      setSelection(next);
      switched = true;
    } catch (error) {
      if (controller.signal.aborted) return;
      if (seeking) {
        clearSeek();
        if (resumePlaying) void media.play().catch(fail);
      }
      fail(error);
    } finally {
      if (pendingSwitch.current === controller) pendingSwitch.current = null;
      transitioning.current = false;
      seekSwitch.current = false;
      setSwitching(false);
      const queued = seekTarget.current;
      if (!switched && queued !== null && !closed.current) {
        if (seeking && controller.signal.aborted) void switchSession({}, queued, resumePlaying);
        else void seek(queued).catch(fail);
      }
    }
  }
  function reconnect(failure: Error) {
    const now = Date.now();
    const recent = reconnects.current.filter((at) => now - at < RECONNECT_WINDOW_MS);
    if (!session || transitioning.current) return;
    if (recent.length >= RECONNECT_ATTEMPTS) {
      reconnects.current = recent;
      fail(failure);
      return;
    }
    reconnects.current = [...recent, now];
    dismissFailure();
    void switchSession({});
  }
  function recover(failure: Error) {
    const mode = session?.plan.mode;
    if (!session || transitioning.current) return;
    dismissFailure();
    if (mode === "direct" || mode === "remux") void switchSession({ conversion: "audio" });
    else if (mode === "audio-transcode") void switchSession({ conversion: "video" });
    else fail(failure);
  }
  function rememberTracks(choice: Omit<Parameters<typeof item_languages_remember>[2], "file_id">) {
    if (item.protected || !session) return;
    item_languages_remember(api, { id: item.id }, { file_id: session.file_id, ...choice }).then(
      () => window.dispatchEvent(new Event(languageChoiceEvent)),
      progressFailed,
    );
  }
  function rememberSubtitleDelay(milliseconds: number) {
    if (item.protected) return;
    try {
      rememberTitleTracks(item.id, { subtitleDelay: milliseconds });
    } catch (error) {
      fail(error);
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
    rememberTracks({ audio_track: track.index });
    void switchSession({ audio_track: track.index });
  }
  function chooseSubtitle(choice: SubtitleChoice) {
    const serverSubtitle =
      session?.plan.subtitle_track != null || Boolean(session?.plan.subtitle_file_id);
    const localOnly = Boolean(localSubtitle) && !serverSubtitle;
    setLocalSubtitle(null);
    if (!choice && localOnly) return;
    rememberTracks({
      subtitles: { track: choice?.track?.index, subtitle_file_id: choice?.sidecar?.id },
    });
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
    dismissFailure();
    filesRef.current = [];
    setReady(false);
    setSession(null);
    setSelection({ ...selection });
  }
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      pendingSwitch.current?.abort();
    };
  }, []);
  const progress = usePlaybackProgress({
    api,
    item,
    snapshot: async () => {
      const video = element.current;
      if (!ready || !session || !video || activeSession.current !== session.session_id) return null;
      if (engine === "native") {
        const state = await invoke<NativeSnapshot>("player_snapshot", {
          sessionId: session.session_id,
        });
        return { session: session.session_id, position: state.position, duration: state.duration };
      }
      return {
        session: session.session_id,
        position: currentPosition(),
        duration: session.plan.duration,
        telemetry: telemetry.current?.report(),
      };
    },
    onFailure: progressFailed,
    onRecovered: () => setFailure((current) => (current?.background ? null : current)),
  });
  const save = () => progress.save();
  const saveNow = () => void save().catch(progressFailed);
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
          if (!disposed) saveNow();
        })
        .catch((error) => {
          if (!disposed) fail(error);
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
  }, [sleepTimer, ready, session, engine, fail]);
  function clearSeek() {
    seekTarget.current = null;
    setSeekingTo(null);
  }
  async function seek(position: number) {
    if (engine === "native") {
      const duration = nativeState?.duration;
      if (!ready || !session || duration == null || !Number.isFinite(duration)) return;
      await invoke("control_player", {
        action: "seek",
        position: Math.max(0, Math.min(duration, position)),
        sessionId: session.session_id,
      });
      return;
    }
    if (transitioning.current && !pendingSwitch.current) return;
    const duration = session?.plan.duration;
    const target = Math.max(0, duration ? Math.min(duration, position) : position);
    seekTarget.current = target;
    setSeekingTo(target);
    if (!ready || !session) return;
    if (transitioning.current) {
      if (seekSwitch.current) pendingSwitch.current?.abort();
      return;
    }
    const media = element.current;
    if (!media) return;
    const relative = target - (session.plan.start_position ?? 0);
    const range = adaptivePlayer.current?.seekRange();
    if (range && (relative < range.start - 1 || relative > range.end)) {
      await switchSession({}, target);
      return;
    }
    clearSeek();
    media.currentTime = Math.max(range?.start ?? 0, relative);
  }
  function seekBy(offset: number) {
    if (engine === "native") return seek((nativeState?.position ?? 0) + offset);
    const base =
      seekTarget.current ?? (ready && session ? currentPosition() : resumePosition.current);
    return seek(base + offset);
  }
  const settleSeek = useEffectEvent(() => {
    const target = seekTarget.current;
    if (target === null) return;
    if (target === resumePosition.current) clearSeek();
    else void seek(target).catch(fail);
  });
  useEffect(() => {
    if (ready) settleSeek();
  }, [ready]);
  async function finish(action?: () => Promise<void>) {
    if (transitioning.current) return;
    transitioning.current = true;
    try {
      await progress.idle();
      await save().catch(progressFailed);
      await action?.();
    } catch (error) {
      fail(error);
    } finally {
      transitioning.current = false;
    }
  }
  useEffect(() => {
    const timer = setInterval(() => progress.saveInBackground(), 10000);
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
    const actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
      play: () => void control("play").catch(fail),
      pause: () => void control("pause").then(saveNow, fail),
      seekto: (details) => {
        if (details.seekTime != null) void seek(details.seekTime).catch(fail);
      },
      seekbackward: (details) => void seekBy(-(details.seekOffset ?? 10)).catch(fail),
      seekforward: (details) => void seekBy(details.seekOffset ?? 10).catch(fail),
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
        if (!(error instanceof DOMException) || error.name !== "NotSupportedError") fail(error);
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
    fail,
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
          if (!disposed) fail(error);
        })
        .finally(() => {
          querying = false;
        });
    }, 1000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [engine, ready, session, fail]);
  const source = files.find((candidate) => candidate.file_id === session?.file_id);
  const close = () => void save().catch(onError).finally(onClose);
  const mediaFailed = (media: HTMLMediaElement) => {
    const code = media.error?.code;
    const failure = new Error("Playback failed. Close the player and try again.");
    if (code === MediaError.MEDIA_ERR_DECODE || code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED)
      recover(failure);
    else if (code === MediaError.MEDIA_ERR_NETWORK) reconnect(failure);
    else if (code !== MediaError.MEDIA_ERR_ABORTED) fail(failure);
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
        error={failure?.text ?? ""}
        lyrics={lyrics}
        sleepTimer={sleepTimer}
        onSeek={seek}
        onClose={close}
        onError={fail}
        onHide={onHide}
        onSave={saveNow}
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
      keepControlsVisible={!ready || switching || Boolean(failure)}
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
            if (!transitioning.current) saveNow();
          }}
          onVolumeChange={(event) => {
            const { volume, muted } = event.currentTarget;
            const saved = preferencesRef.current;
            if (ready && (saved.volume !== volume || saved.muted !== muted))
              changePreferences({ ...saved, volume, muted });
          }}
          onEnded={() => {
            if (preferences.autoplayNext || !onNext) void finish(onEnded);
            else saveNow();
          }}
          onError={(event) => mediaFailed(event.currentTarget)}
        />
        <SubtitleOverlay
          element={element}
          preferences={preferences}
          shift={subtitleDelay / 1000 - (session?.plan.start_position ?? 0)}
        />
      </div>
      {isWindows() && (follow.video || follow.subtitles) && (
        <PointerFollower
          element={element}
          settings={follow}
          preferences={preferences}
          onError={fail}
        />
      )}
      <div className="player-feedback">
        {subtitleStatus && (
          <p className="player-subtitle-status" role="status">
            {subtitleStatus === "preparing"
              ? "Preparing subtitles…"
              : "This subtitle is unavailable."}
          </p>
        )}
        {item.protected && <button onClick={onHide}>Hide protected libraries</button>}
        {failure && (
          <div className="player-error" role="alert">
            <p>{failure.text}</p>
            {!failure.background && <button onClick={retry}>Try again</button>}
          </div>
        )}
        {(!ready || switching) && !failure && <Spinner label="Loading playback" />}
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
          switching={switching}
          preferences={preferences}
          quality={requestedQuality(selection, source, preferences)}
          subtitleDelay={subtitleDelay}
          localSubtitle={localSubtitle?.name ?? null}
          resumed={(item.position ?? 0) > 0}
          queueLabel="episode"
          upNext={upNext}
          sleepTimer={sleepTimer}
          follow={isWindows() ? follow : undefined}
          onPreferences={changePreferences}
          onFollow={changeFollow}
          seekingTo={seekingTo}
          onSeek={seek}
          onSeekBy={seekBy}
          onError={fail}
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
