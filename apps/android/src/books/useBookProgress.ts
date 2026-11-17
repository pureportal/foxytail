import { useCallback, useEffect, useRef } from "react";
import { ToastAndroid } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Book, BookFile, BookProgress } from "@foxytail/contracts";
import { message, saveBookProgress } from "@foxytail/features";
import type { ReaderLocation } from "./readerEngine";

export function useBookProgress(
  api: Api,
  book: Book,
  file: BookFile,
  onProgress: (progress: BookProgress) => void,
) {
  const pending = useRef<ReaderLocation | null>(null);
  const last = useRef<ReaderLocation | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(onProgress);
  latest.current = onProgress;
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const next = pending.current;
    pending.current = null;
    if (!next) return;
    saveBookProgress(api, book.id, {
      file_id: file.id,
      locator: next.locator,
      fraction: next.atEnd ? 1 : next.fraction,
      finished: next.atEnd,
    }).then(
      (progress) => latest.current(progress),
      (error: unknown) => ToastAndroid.show(message(error), ToastAndroid.SHORT),
    );
  }, [api, book.id, file.id]);
  useEffect(() => flush, [flush]);
  const opened = useRef(false);
  const record = useCallback(
    (location: ReaderLocation) => {
      last.current = location;
      if (!opened.current) {
        opened.current = true;
        return;
      }
      pending.current = location;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 1500);
    },
    [flush],
  );
  return { record, flush, last };
}
