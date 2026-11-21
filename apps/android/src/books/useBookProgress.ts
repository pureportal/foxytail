import { useCallback, useEffect, useMemo, useRef } from "react";
import { ToastAndroid } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Book, BookFile, BookProgress } from "@foxytail/contracts";
import { BookProgressSaver, message } from "@foxytail/features";
import type { ReaderLocation } from "./readerEngine";

export function useBookProgress(
  api: Api,
  book: Book,
  file: BookFile,
  onProgress: (progress: BookProgress) => void,
) {
  const last = useRef<ReaderLocation | null>(null);
  const latest = useRef(onProgress);
  latest.current = onProgress;
  const saver = useMemo(
    () =>
      new BookProgressSaver(
        api,
        book.id,
        (progress) => latest.current(progress),
        (error) => ToastAndroid.show(message(error), ToastAndroid.SHORT),
      ),
    [api, book.id],
  );
  const flush = useCallback(() => saver.flush(), [saver]);
  useEffect(() => () => saver.close(), [saver]);
  const opened = useRef(false);
  const record = useCallback(
    (location: ReaderLocation) => {
      last.current = location;
      if (!opened.current) {
        opened.current = true;
        return;
      }
      saver.queue({
        file_id: file.id,
        locator: location.locator,
        fraction: location.atEnd ? 1 : location.fraction,
        finished: location.atEnd,
      });
    },
    [file.id, saver],
  );
  return { record, flush, last };
}
