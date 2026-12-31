import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Platform,
  Pressable,
  View,
  useTVEventHandler,
  useWindowDimensions,
} from "react-native";
import type { Book, BookFile } from "@foxytail/contracts";
import { bookFileUrl, bookPageUrl, message } from "@foxytail/features";
import Media from "../specs/NativeMedia";
import { usePalette } from "../palette";
import { Text } from "../ThemedText";
import type { ReaderEngine, ReaderLocation } from "./readerEngine";

function PageImage({
  load,
  width,
  height,
}: {
  load: () => Promise<string>;
  width: number;
  height: number;
}) {
  const palette = usePalette();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    load().then(
      (value) => active && setUri(value),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [load]);
  return (
    <View style={{ width, height, alignItems: "center", justifyContent: "center" }}>
      {uri ? (
        <Image source={{ uri }} resizeMode="contain" style={{ width, height }} accessible={false} />
      ) : failed ? (
        <Text style={{ color: "#c9c9c9" }}>Page unavailable</Text>
      ) : (
        <ActivityIndicator size="large" color={palette.accent} />
      )}
    </View>
  );
}

export function ImagePages({
  book,
  file,
  locator,
  fraction,
  rightToLeft,
  blocked,
  onReady,
  onLocation,
  onMenu,
  onError,
}: {
  book: Book;
  file: BookFile;
  locator: string | null;
  fraction: number;
  rightToLeft: boolean;
  blocked: boolean;
  onReady: (engine: ReaderEngine) => void;
  onLocation: (location: ReaderLocation) => void;
  onMenu: () => void;
  onError: (error: string) => void;
}) {
  const palette = usePalette();
  const { width, height } = useWindowDimensions();
  const pdf = file.reader === "pdf";
  const version = `${file.id}:${file.size}`;
  const document = useRef<Promise<string> | null>(null);
  const list = useRef<FlatList<number>>(null);
  const [count, setCount] = useState(pdf ? 0 : (file.pages ?? 0));
  const [index, setIndex] = useState<number | null>(null);
  const current = useRef(0);
  useEffect(() => {
    if (!pdf) return;
    document.current = Media.bookResource(bookFileUrl(book.id, file.id), version);
    document.current
      .then((path) => Media.pdfPage(path, 0, 400))
      .then((result) => setCount((JSON.parse(result) as { pages: number }).pages))
      .catch((error: unknown) => onError(message(error)));
  }, [book.id, file.id, pdf, version]);
  const start = useMemo(() => {
    if (!count) return 0;
    const saved = /^\d+$/.test(locator ?? "") ? Number(locator) - (pdf ? 1 : 0) : null;
    return Math.min(count - 1, Math.max(0, saved ?? Math.round(fraction * (count - 1))));
  }, [count]);
  const report = useCallback(
    (target: number) => {
      current.current = target;
      setIndex(target);
      onLocation({
        locator: String(pdf ? target + 1 : target),
        fraction: count > 1 ? target / (count - 1) : 1,
        atEnd: target >= count - 1,
        chapter: null,
        chapterIndex: null,
        position: `${target + 1} / ${count}`,
      });
    },
    [count, pdf, onLocation],
  );
  const go = useCallback(
    (target: number) => {
      const next = Math.min(count - 1, Math.max(0, target));
      list.current?.scrollToIndex({ index: next, animated: !Platform.isTV });
      report(next);
    },
    [count, report],
  );
  useEffect(() => {
    if (!count) return;
    report(start);
    onReady({
      turn: (delta) => go(current.current + delta),
      seek: (value) => go(Math.round(value * (count - 1))),
      open: () => undefined,
      passage: () => null,
      step: 1 / Math.max(1, count - 1),
    });
  }, [count]);
  const forward = rightToLeft ? -1 : 1;
  useTVEventHandler((event) => {
    if (blocked || !count) return;
    if (event.eventType === "left") go(current.current - forward);
    else if (event.eventType === "right") go(current.current + forward);
    else if (event.eventType === "select" || event.eventType === "up" || event.eventType === "down")
      onMenu();
  });
  const page = useCallback(
    (target: number) => () =>
      pdf
        ? document.current!.then((path) =>
            Media.pdfPage(path, target, Math.min(2048, Math.round(width * 1.5))).then(
              (result) => (JSON.parse(result) as { uri: string }).uri,
            ),
          )
        : Media.bookResource(bookPageUrl(book.id, file.id, target), version),
    [book.id, file.id, pdf, version, width],
  );
  const pages = useMemo(() => Array.from({ length: count }, (_, value) => value), [count]);
  if (!count) return <ActivityIndicator size="large" color={palette.accent} style={{ flex: 1 }} />;
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      ref={list}
      data={pages}
      horizontal
      pagingEnabled
      inverted={rightToLeft}
      initialScrollIndex={start}
      windowSize={3}
      initialNumToRender={1}
      maxToRenderPerBatch={2}
      showsHorizontalScrollIndicator={false}
      getItemLayout={(_, item) => ({ length: width, offset: width * item, index: item })}
      keyExtractor={(item) => String(item)}
      onMomentumScrollEnd={(event) => {
        const next = Math.round(event.nativeEvent.contentOffset.x / width);
        if (next !== current.current) report(next);
      }}
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="image"
          accessibilityLabel={`Page ${item + 1}`}
          focusable={false}
          onPress={(event) => {
            const x = event.nativeEvent.locationX;
            if (x < width * 0.28) go(current.current - forward);
            else if (x > width * 0.72) go(current.current + forward);
            else onMenu();
          }}
        >
          {index !== null && Math.abs(item - index) <= 2 ? (
            <PageImage load={page(item)} width={width} height={height} />
          ) : (
            <View style={{ width, height }} />
          )}
        </Pressable>
      )}
    />
  );
}
