import { useEffect, useState, type RefObject } from "react";

const hideAfterMilliseconds = 3000;

export function usePlayerChrome(element: RefObject<HTMLMediaElement | null>, keepVisible: boolean) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const media = element.current;
    const surface = media?.closest<HTMLElement>(".player-window");
    if (!media || !surface) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let keyboard = false;
    let mouse = true;
    let pressing = false;
    let shown = true;
    const controls = ".player-heading, .playback-console, .player-panel";
    const show = (next: boolean) => {
      shown = next;
      setVisible(next);
    };
    const pinned = () =>
      keepVisible ||
      media.paused ||
      media.ended ||
      media.seeking ||
      media.readyState < 3 ||
      pressing ||
      Boolean(surface.querySelector(".player-panel, .player-goto, [role=alert]")) ||
      (mouse && Boolean(surface.querySelector(".player-heading:hover, .playback-console:hover"))) ||
      (keyboard &&
        document.activeElement instanceof Element &&
        Boolean(document.activeElement.closest(controls)));
    const hide = () => {
      if (!pinned()) show(false);
    };
    const reveal = () => {
      show(true);
      clearTimeout(timer);
      timer = setTimeout(hide, hideAfterMilliseconds);
    };
    const pointermove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      mouse = true;
      reveal();
    };
    const keydown = () => {
      keyboard = true;
      reveal();
    };
    const pointerdown = (event: PointerEvent) => {
      keyboard = false;
      mouse = event.pointerType === "mouse";
      const onVideo = event.target instanceof Element && event.target.closest(".player-viewport");
      if (!mouse && onVideo && shown && !pinned()) {
        clearTimeout(timer);
        show(false);
        return;
      }
      pressing = !onVideo;
      reveal();
    };
    const release = () => {
      if (!pressing) return;
      pressing = false;
      reveal();
    };
    const leave = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      clearTimeout(timer);
      hide();
    };
    const mediaEvents = [
      "playing",
      "pause",
      "ended",
      "waiting",
      "seeking",
      "seeked",
      "emptied",
      "error",
    ];
    for (const event of mediaEvents) media.addEventListener(event, reveal);
    surface.addEventListener("pointermove", pointermove);
    surface.addEventListener("pointerdown", pointerdown);
    surface.addEventListener("pointerleave", leave);
    document.addEventListener("pointerup", release);
    document.addEventListener("pointercancel", release);
    document.addEventListener("keydown", keydown, true);
    surface.addEventListener("focusin", reveal);
    surface.addEventListener("focusout", reveal);
    const panels = new MutationObserver(reveal);
    panels.observe(surface, { childList: true, subtree: false });
    reveal();
    return () => {
      clearTimeout(timer);
      panels.disconnect();
      for (const event of mediaEvents) media.removeEventListener(event, reveal);
      surface.removeEventListener("pointermove", pointermove);
      surface.removeEventListener("pointerdown", pointerdown);
      surface.removeEventListener("pointerleave", leave);
      document.removeEventListener("pointerup", release);
      document.removeEventListener("pointercancel", release);
      document.removeEventListener("keydown", keydown, true);
      surface.removeEventListener("focusin", reveal);
      surface.removeEventListener("focusout", reveal);
    };
  }, [element, keepVisible]);
  return keepVisible || visible;
}
