import { useEffect, useRef, useState } from "react";

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function usePlayerPreview(
  url: string | null | undefined,
  position: number | null,
  duration: number,
) {
  const frames = useRef(new Map<number, string>());
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    frames.current.clear();
    setFrame(null);
  }, [url]);
  const step = Math.max(5, Math.ceil(duration / 200));
  const at = position === null ? null : Math.floor(Math.max(0, position) / step) * step;
  useEffect(() => {
    if (!url || at === null) return;
    const saved = frames.current.get(at);
    if (saved) {
      setFrame(saved);
      return;
    }
    const controller = new AbortController();
    const load = async () => {
      const response = await fetch(`${url}&at=${at}`, { signal: controller.signal });
      if (!response.ok) throw new Error("Preview frame unavailable");
      const image = await dataUrl(await response.blob());
      frames.current.set(at, image);
      if (!controller.signal.aborted) setFrame(image);
    };
    const timer = setTimeout(() => {
      void load().catch(() => {
        if (!controller.signal.aborted) setFrame(null);
      });
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, at]);
  return frame;
}
