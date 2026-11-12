import { useEffect, useEffectEvent, useImperativeHandle, useRef, type Ref } from "react";
import "./youtube-player.css";

const playerOrigin = "https://www.youtube.com";

export type PlayerState = "unstarted" | "ended" | "playing" | "paused" | "buffering" | "cued";

const states: Record<number, PlayerState> = {
  [-1]: "unstarted",
  0: "ended",
  1: "playing",
  2: "paused",
  3: "buffering",
  5: "cued",
};

export type PlayerProgress = { position: number; duration: number | null };

export type YoutubePlayerHandle = {
  seekTo: (seconds: number) => void;
};

export function YoutubePlayer({
  video,
  title,
  start,
  autoplay = true,
  onState,
  onTime,
  ref,
}: {
  video: string;
  title: string;
  start: number | null;
  autoplay?: boolean;
  onState?: (state: PlayerState) => void;
  onTime?: (progress: PlayerProgress) => void;
  ref?: Ref<YoutubePlayerHandle>;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const connected = useRef(false);
  const latest = useRef<PlayerProgress>({ position: start ?? 0, duration: null });
  const command = (func: string, args: unknown[] = []) =>
    frame.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args, id: video, channel: "widget" }),
      playerOrigin,
    );
  useImperativeHandle(ref, () => ({
    seekTo: (seconds) => {
      command("seekTo", [seconds, true]);
      command("playVideo");
    },
  }));
  const receive = useEffectEvent((event: MessageEvent) => {
    if (event.origin !== playerOrigin || event.source !== frame.current?.contentWindow) return;
    if (typeof event.data !== "string") return;
    connected.current = true;
    let message: { event?: string; info?: unknown };
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message.event === "onStateChange" && typeof message.info === "number") {
      const state = states[message.info];
      if (state) onState?.(state);
      return;
    }
    if (message.event !== "infoDelivery" || !message.info || typeof message.info !== "object")
      return;
    const info = message.info as {
      currentTime?: unknown;
      duration?: unknown;
      playerState?: unknown;
    };
    if (typeof info.playerState === "number") {
      const state = states[info.playerState];
      if (state) onState?.(state);
    }
    if (typeof info.currentTime === "number" || typeof info.duration === "number") {
      latest.current = {
        position: typeof info.currentTime === "number" ? info.currentTime : latest.current.position,
        duration:
          typeof info.duration === "number" && info.duration > 0
            ? info.duration
            : latest.current.duration,
      };
      onTime?.(latest.current);
    }
  });
  useEffect(() => {
    const listener = (event: MessageEvent) => receive(event);
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, []);
  const listen = () => {
    connected.current = false;
    let attempts = 0;
    const announce = () => {
      if (connected.current || attempts++ > 40) return;
      frame.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: video, channel: "widget" }),
        playerOrigin,
      );
      window.setTimeout(announce, 250);
    };
    announce();
  };
  const source = new URL(`${playerOrigin}/embed/${encodeURIComponent(video)}`);
  source.searchParams.set("enablejsapi", "1");
  source.searchParams.set("origin", window.location.origin);
  source.searchParams.set("playsinline", "1");
  source.searchParams.set("rel", "0");
  if (autoplay) source.searchParams.set("autoplay", "1");
  if (start) source.searchParams.set("start", String(Math.floor(start)));
  return (
    <div className="yt-player">
      <iframe
        ref={frame}
        key={video}
        src={source.toString()}
        title={title}
        referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen; web-share"
        allowFullScreen
        onLoad={listen}
      />
    </div>
  );
}
