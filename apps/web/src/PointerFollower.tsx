import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { createPortal } from "react-dom";
import { invoke } from "./native";
import { followLayout, type FollowPlacement, type PointerFollow } from "./pointerFollow";
import { captionColors, type PlayerPreferences } from "./playerPreferences";
import { renderCues, watchCues } from "./subtitleCues";

const address = "about:blank#foxytail-follow";

const followerStyle = `
html, body { margin: 0; overflow: hidden; background: transparent; }
.follower-lines > span {
  background: rgb(0 0 0 / var(--backdrop));
  padding: 0.08em 0.4em;
  border-radius: 0.25em;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  text-shadow: 0 0 3px #000, 0 0 2px #000, 0 1px 2px #000;
  white-space: pre-line;
}
`;

function followerReady(opened: Window) {
  try {
    return (
      opened.location.hash === "#foxytail-follow" &&
      opened.document.readyState === "complete" &&
      Boolean(opened.document.body)
    );
  } catch (error) {
    if (error instanceof DOMException && error.name === "SecurityError") return false;
    throw error;
  }
}

async function openFollower() {
  const opened = window.open(address, "foxytail-follow", "popup,width=320,height=180");
  if (!opened) throw new Error("The follower window could not open.");
  const deadline = performance.now() + 5000;
  while (!followerReady(opened)) {
    if (performance.now() > deadline) throw new Error("The follower window could not open.");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return opened;
}

export function PointerFollower({
  element,
  settings,
  preferences,
  onError,
}: {
  element: RefObject<HTMLMediaElement | null>;
  settings: PointerFollow;
  preferences: PlayerPreferences;
  onError: (error: unknown) => void;
}) {
  const [popup, setPopup] = useState<Window | null>(null);
  const [aspect, setAspect] = useState(16 / 9);
  const [side, setSide] = useState<FollowPlacement>(settings.placement);
  const [overPlayer, setOverPlayer] = useState(() => document.documentElement.matches(":hover"));
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const report = useEffectEvent(onError);
  const layout = followLayout(settings, aspect);
  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | null = null;
    void listen<FollowPlacement>("follow://side", (event) => setSide(event.payload)).then(
      (unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      },
      report,
    );
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);
  useEffect(() => {
    let disposed = false;
    void openFollower()
      .then((opened) => {
        if (disposed) void invoke("stop_following").catch(report);
        else setPopup(opened);
      })
      .catch((error) => {
        if (!disposed) report(error);
      });
    return () => {
      disposed = true;
      void invoke("stop_following").catch(report);
    };
  }, []);
  useEffect(() => {
    if (!popup) return;
    void invoke("follow_pointer", {
      layout: {
        width: layout.width,
        height: layout.height,
        placement: layout.placement,
        distance: layout.distance,
      },
    }).catch(report);
  }, [popup, layout.width, layout.height, layout.placement, layout.distance]);
  useEffect(() => {
    const root = document.documentElement;
    const enter = () => setOverPlayer(true);
    const leave = () => setOverPlayer(false);
    root.addEventListener("mouseenter", enter);
    root.addEventListener("mouseleave", leave);
    return () => {
      root.removeEventListener("mouseenter", enter);
      root.removeEventListener("mouseleave", leave);
    };
  }, []);
  useEffect(() => {
    const video = element.current;
    if (!(video instanceof HTMLVideoElement)) return;
    const measure = () => {
      if (video.videoWidth && video.videoHeight) setAspect(video.videoWidth / video.videoHeight);
    };
    video.addEventListener("loadedmetadata", measure);
    video.addEventListener("resize", measure);
    measure();
    return () => {
      video.removeEventListener("loadedmetadata", measure);
      video.removeEventListener("resize", measure);
    };
  }, [element]);
  useEffect(() => {
    const video = element.current;
    const surface = canvas.current;
    const context = surface?.getContext("2d");
    if (!popup || !settings.video || !(video instanceof HTMLVideoElement) || !surface || !context)
      return;
    let drawn = -1;
    let frame = 0;
    const draw = () => {
      const width = Math.round(surface.clientWidth * popup.devicePixelRatio);
      const height = Math.round(surface.clientHeight * popup.devicePixelRatio);
      if (surface.width !== width || surface.height !== height) {
        surface.width = width;
        surface.height = height;
        drawn = -1;
      }
      if (video.readyState >= 2 && video.videoWidth > 0 && video.currentTime !== drawn) {
        context.drawImage(video, 0, 0, width, height);
        drawn = video.currentTime;
      }
      frame = popup.requestAnimationFrame(draw);
    };
    frame = popup.requestAnimationFrame(draw);
    return () => popup.cancelAnimationFrame(frame);
  }, [popup, settings.video, element]);
  useEffect(() => {
    const video = element.current;
    const container = text.current;
    if (!popup || !settings.subtitles || !video || !container) return;
    const watcher = watchCues(video, (cues) => renderCues(container, cues));
    return () => watcher.stop();
  }, [popup, settings.subtitles, element]);
  if (!popup) return null;
  const textAlignment =
    side === "above" ? "flex-end" : side === "below" || settings.video ? "flex-start" : "center";
  return createPortal(
    <div
      style={{
        width: layout.width,
        height: layout.height,
        display: "flex",
        flexDirection: side === "below" ? "column-reverse" : "column",
        alignItems: "center",
        opacity: overPlayer ? 0 : 1,
        transition: "opacity 160ms ease",
      }}
    >
      <style>{followerStyle}</style>
      {settings.video && (
        <canvas
          ref={canvas}
          style={{
            display: "block",
            width: settings.videoWidth,
            height: layout.videoHeight,
            borderRadius: 6,
            opacity: settings.videoOpacity / 100,
          }}
        />
      )}
      {settings.subtitles && (
        <div
          ref={text}
          className="follower-lines"
          style={
            {
              "--backdrop": settings.backdrop / 100,
              flex: 1,
              width: "100%",
              boxSizing: "border-box",
              padding: "6px 8px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: textAlignment,
              gap: 2,
              textAlign: "center",
              lineHeight: 1.35,
              fontSize: settings.textSize,
              fontFamily:
                preferences.subtitleFont === "sans-serif"
                  ? "'Segoe UI', system-ui, sans-serif"
                  : preferences.subtitleFont,
              fontWeight: 600,
              color: captionColors[preferences.subtitleColor],
              opacity: settings.textOpacity / 100,
            } as CSSProperties
          }
        />
      )}
    </div>,
    popup.document.body,
  );
}
