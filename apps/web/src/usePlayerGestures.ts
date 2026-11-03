import { useEffect, useEffectEvent, type RefObject } from "react";

const singleClickDelay = 220;
const doubleTapWindow = 300;
const holdDelay = 500;
const holdMovementLimit = 10;
const wheelNotch = 100;
const wheelVolumeStep = 0.05;

export function usePlayerGestures(
  element: RefObject<HTMLMediaElement | null>,
  actions: {
    togglePlay: () => void;
    toggleFullscreen: () => void;
    seekBy: (seconds: number) => void;
    closePanel: () => boolean;
    holdSpeed: (active: boolean) => void;
    changeVolume: (change: number) => void;
  },
) {
  const click = useEffectEvent(() => {
    if (!actions.closePanel()) actions.togglePlay();
  });
  const fullscreen = useEffectEvent(() => actions.toggleFullscreen());
  const tap = useEffectEvent((forward: boolean) => actions.seekBy(forward ? 10 : -10));
  const closePanel = useEffectEvent(() => actions.closePanel());
  const holdSpeed = useEffectEvent((active: boolean) => actions.holdSpeed(active));
  const changeVolume = useEffectEvent((change: number) => actions.changeVolume(change));
  useEffect(() => {
    const viewport = element.current?.closest<HTMLElement>(".player-viewport");
    if (!viewport) return;
    let clickTimer: ReturnType<typeof setTimeout> | undefined;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    let holding = false;
    let lastTap = 0;
    let pressX = 0;
    let pressY = 0;
    let wheel = 0;
    const releaseHold = () => {
      clearTimeout(holdTimer);
      holdTimer = undefined;
      if (!holding) return false;
      holding = false;
      holdSpeed(false);
      return true;
    };
    const pointerdown = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      pressX = event.clientX;
      pressY = event.clientY;
      holdTimer = setTimeout(() => {
        holding = true;
        holdSpeed(true);
      }, holdDelay);
    };
    const pointermove = (event: PointerEvent) => {
      if (
        Math.abs(event.clientX - pressX) > holdMovementLimit ||
        Math.abs(event.clientY - pressY) > holdMovementLimit
      )
        clearTimeout(holdTimer);
    };
    const pointerup = (event: PointerEvent) => {
      if (releaseHold()) return;
      if (event.pointerType === "mouse") {
        if (event.button !== 0) return;
        clearTimeout(clickTimer);
        clickTimer = setTimeout(click, singleClickDelay);
        return;
      }
      const now = performance.now();
      if (now - lastTap < doubleTapWindow) {
        const box = viewport.getBoundingClientRect();
        tap(event.clientX - box.left > box.width / 2);
        lastTap = 0;
      } else {
        lastTap = now;
        closePanel();
      }
    };
    const doubleClick = () => {
      clearTimeout(clickTimer);
      fullscreen();
    };
    const contextmenu = (event: Event) => {
      if (holding || holdTimer !== undefined) event.preventDefault();
    };
    const scroll = (event: WheelEvent) => {
      wheel += event.deltaY;
      if (Math.abs(wheel) < wheelNotch) return;
      changeVolume(wheel < 0 ? wheelVolumeStep : -wheelVolumeStep);
      wheel = 0;
    };
    viewport.addEventListener("pointerdown", pointerdown);
    viewport.addEventListener("pointermove", pointermove);
    viewport.addEventListener("pointerup", pointerup);
    viewport.addEventListener("pointercancel", releaseHold);
    viewport.addEventListener("pointerleave", releaseHold);
    viewport.addEventListener("dblclick", doubleClick);
    viewport.addEventListener("contextmenu", contextmenu);
    viewport.addEventListener("wheel", scroll, { passive: true });
    return () => {
      clearTimeout(clickTimer);
      clearTimeout(holdTimer);
      viewport.removeEventListener("pointerdown", pointerdown);
      viewport.removeEventListener("pointermove", pointermove);
      viewport.removeEventListener("pointerup", pointerup);
      viewport.removeEventListener("pointercancel", releaseHold);
      viewport.removeEventListener("pointerleave", releaseHold);
      viewport.removeEventListener("dblclick", doubleClick);
      viewport.removeEventListener("contextmenu", contextmenu);
      viewport.removeEventListener("wheel", scroll);
    };
  }, [element]);
}
