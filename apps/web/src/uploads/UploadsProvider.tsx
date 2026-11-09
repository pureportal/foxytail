import { UploadQueue, message } from "@foxytail/features";
import type { UploadTarget } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { notify } from "../Toasts";
import { UploadsTray } from "./UploadsTray";
import "./uploads.css";

const UploadsContext = createContext<UploadQueue | null>(null);

export function UploadsProvider({
  api,
  enabled,
  children,
}: {
  api: Api;
  enabled: boolean;
  children: ReactNode;
}) {
  const queue = useMemo(
    () => (enabled ? new UploadQueue(api, globalThis.localStorage ?? null) : null),
    [api, enabled],
  );
  useEffect(() => {
    if (!queue) return;
    void queue.sync().catch((error) => notify(message(error)));
    return () => queue.stop();
  }, [queue]);
  return (
    <UploadsContext.Provider value={queue}>
      {children}
      {queue && <UploadsTray queue={queue} />}
    </UploadsContext.Provider>
  );
}

export function useUploads() {
  return useContext(UploadsContext);
}

export function useUploadDrop(target: UploadTarget | null, title: string, onImported?: () => void) {
  const queue = useUploads();
  const [over, setOver] = useState(false);
  const key = target ? JSON.stringify(target) : null;
  useEffect(() => {
    if (!queue || !key) return;
    const destination = JSON.parse(key) as UploadTarget;
    let depth = 0;
    const carriesFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setOver(true);
    };
    const hover = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const leave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setOver(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length)
        void queue.add(files, destination, title).catch((error) => notify(message(error)));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", hover);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", hover);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [queue, key, title]);
  useEffect(() => {
    if (!queue || !onImported) return;
    return queue.onImported(() => onImported());
  }, [queue, onImported]);
  return over;
}

export function DropOverlay({ visible, title }: { visible: boolean; title: string }) {
  if (!visible) return null;
  return (
    <div className="upload-drop-overlay" aria-hidden="true">
      <p>Add to {title}</p>
    </div>
  );
}
