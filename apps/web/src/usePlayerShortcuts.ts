import { useEffect, useEffectEvent, type RefObject } from "react";

export type PlayerShortcutActions = {
  togglePlay: () => void;
  seekBy: (seconds: number) => void;
  seekToFraction: (fraction: number) => void;
  changeVolume: (change: number) => void;
  toggleMute: () => void;
  toggleFullscreen: () => void;
  toggleSubtitles: () => void;
  nextSubtitle: () => void;
  nextAudio: () => void;
  shiftSubtitles: (milliseconds: number) => void;
  changeRate: (direction: 1 | -1) => void;
  stepSubtitleLine: (direction: 1 | -1) => void;
  showSubtitleLines: () => void;
  goToTime: () => void;
  stepFrame: (direction: 1 | -1) => void;
  next: () => void;
  previous: () => void;
  cycleFit: () => void;
  cycleLoop: () => void;
  toggleStats: () => void;
  toggleShortcuts: () => void;
  closePanel: () => boolean;
};

export function usePlayerShortcuts(
  element: RefObject<HTMLMediaElement | null>,
  ready: boolean,
  actions: PlayerShortcutActions,
) {
  const keydown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape") {
      if (actions.closePanel()) event.preventDefault();
      return;
    }
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target instanceof HTMLElement) {
      if (target.closest('input:not([type="range"]), select, textarea, [contenteditable="true"]'))
        return;
      if (target.closest('input[type="range"]') && event.key.startsWith("Arrow")) return;
      if (target.closest("button") && (event.key === " " || event.key === "Enter")) return;
    }
    const key = event.key.toLowerCase();
    const handled = () => event.preventDefault();
    if (key === "f") {
      handled();
      actions.toggleFullscreen();
      return;
    }
    if (key === "i") {
      handled();
      actions.toggleStats();
      return;
    }
    if (event.key === "?") {
      handled();
      actions.toggleShortcuts();
      return;
    }
    if (!ready || !element.current) return;
    if (/^[0-9]$/.test(key)) {
      handled();
      actions.seekToFraction(Number(key) / 10);
      return;
    }
    const seek = event.shiftKey ? 60 : 10;
    const command: Record<string, () => void> = {
      " ": actions.togglePlay,
      k: actions.togglePlay,
      j: () => actions.seekBy(-seek),
      l: () => actions.seekBy(seek),
      arrowleft: () => actions.seekBy(-seek),
      arrowright: () => actions.seekBy(seek),
      arrowup: () => actions.changeVolume(0.05),
      arrowdown: () => actions.changeVolume(-0.05),
      m: actions.toggleMute,
      c: actions.toggleSubtitles,
      v: actions.nextSubtitle,
      a: actions.nextAudio,
      g: () => actions.shiftSubtitles(-100),
      h: () => actions.shiftSubtitles(100),
      "[": () => actions.stepSubtitleLine(-1),
      "]": () => actions.stepSubtitleLine(1),
      s: actions.showSubtitleLines,
      t: actions.goToTime,
      "<": () => actions.changeRate(-1),
      ">": () => actions.changeRate(1),
      ",": () => actions.stepFrame(-1),
      ".": () => actions.stepFrame(1),
      n: actions.next,
      p: actions.previous,
      z: actions.cycleFit,
      b: actions.cycleLoop,
    };
    const action = command[key];
    if (action) {
      handled();
      action();
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keydown(event);
    document.addEventListener("keydown", listener, true);
    return () => document.removeEventListener("keydown", listener, true);
  }, []);
}
