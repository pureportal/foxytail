import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { isWindows } from "./native";
import { WindowTitlebar } from "./WindowTitlebar";
import { usePictureInPicture } from "./usePictureInPicture";
import { usePlayerChrome } from "./usePlayerChrome";

export function PlayerSurface({
  title,
  element,
  keepControlsVisible,
  onClose,
  children,
}: {
  title: string;
  element: RefObject<HTMLMediaElement | null>;
  keepControlsVisible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const surface = useRef<HTMLElement>(null);
  const desktop = isWindows();
  const controlsVisible = usePlayerChrome(element, keepControlsVisible);
  const pictureInPicture = usePictureInPicture(element);
  const trigger = useRef<Element | null>(null);
  useEffect(() => {
    if (pictureInPicture) return;
    trigger.current ??= document.activeElement;
    const root = document.getElementById("root");
    const inert = root?.inert ?? false;
    const overflow = document.documentElement.style.overflow;
    if (root) {
      root.inert = true;
      root.dataset.covered = "";
    }
    document.documentElement.style.overflow = "hidden";
    surface.current?.focus({ preventScroll: true });
    return () => {
      if (root) {
        root.inert = inert;
        delete root.dataset.covered;
      }
      document.documentElement.style.overflow = overflow;
    };
  }, [pictureInPicture]);
  useEffect(
    () => () => {
      const origin = trigger.current;
      if (origin instanceof HTMLElement && origin.isConnected)
        origin.focus({ preventScroll: true });
    },
    [],
  );
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.fullscreenElement &&
        !document.pictureInPictureElement &&
        !(event.target instanceof HTMLSelectElement)
      ) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  return createPortal(
    <main
      ref={surface}
      className={`player player-window${desktop ? " player-desktop" : ""}${controlsVisible ? "" : " player-chrome-hidden"}${pictureInPicture ? " player-picture" : ""}`}
      aria-label="Video player"
      inert={pictureInPicture}
      tabIndex={-1}
    >
      <header className="player-heading">
        {desktop ? (
          <WindowTitlebar title={<h1>{title}</h1>}>
            <button aria-label="Close player" onClick={onClose}>
              <Icon name="back" />
            </button>
          </WindowTitlebar>
        ) : (
          <>
            <button className="player-icon-button" aria-label="Close player" onClick={onClose}>
              <Icon name="back" />
            </button>
            <h1>{title}</h1>
          </>
        )}
      </header>
      <div className="player-content">{children}</div>
    </main>,
    document.body,
  );
}
