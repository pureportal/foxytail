import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  View,
  useTVEventHandler,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Api } from "@foxytail/sdk";
import type { Book, BookFile, BookProgress, BookText } from "@foxytail/contracts";
import {
  bookFileUrl,
  bookPageUrl,
  languageName,
  message,
  resumeLocator,
  saveBookProgress,
  volumeLabel,
} from "@foxytail/features";
import Media from "../specs/NativeMedia";
import { Text } from "../ThemedText";
import { Button } from "../controls";
import { useTheme } from "../ThemeProvider";
import { ReaderAssistant, useReaderAssistant } from "./ReaderAssistant";

export const androidReadable = (file: BookFile) =>
  file.available &&
  (file.reader === "pages" ||
    file.reader === "pdf" ||
    ["epub", "fb2", "fbz", "txt"].includes(file.format));

type Location = { locator: string; fraction: number; atEnd: boolean; position: string };

function useProgress(
  api: Api,
  book: Book,
  file: BookFile,
  onProgress: (progress: BookProgress) => void,
) {
  const pending = useRef<Location | null>(null);
  const last = useRef<Location | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(onProgress);
  latest.current = onProgress;
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const next = pending.current;
    pending.current = null;
    if (!next) return;
    void saveBookProgress(api, book.id, {
      file_id: file.id,
      locator: next.locator,
      fraction: next.atEnd ? 1 : next.fraction,
      finished: next.atEnd,
    })
      .then((progress) => latest.current(progress))
      .catch(() => undefined);
  }, [api, book.id, file.id]);
  useEffect(() => flush, [flush]);
  const opened = useRef(false);
  const record = useCallback(
    (location: Location) => {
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

function PageImage({
  load,
  width,
  height,
}: {
  load: () => Promise<string>;
  width: number;
  height: number;
}) {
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
        <Text>Page unavailable</Text>
      ) : (
        <ActivityIndicator size="large" />
      )}
    </View>
  );
}

function Pager({
  count,
  start,
  rightToLeft,
  page,
  onPage,
  onCenter,
  pager,
}: {
  count: number;
  start: number;
  rightToLeft: boolean;
  page: (index: number, width: number, height: number) => () => Promise<string>;
  onPage: (index: number) => void;
  onCenter: () => void;
  pager: RefObject<((delta: number) => void) | null>;
}) {
  const { width, height } = useWindowDimensions();
  const list = useRef<FlatList<number>>(null);
  const [index, setIndex] = useState(start);
  const current = useRef(start);
  const go = useCallback(
    (next: number) => {
      const target = Math.min(count - 1, Math.max(0, next));
      current.current = target;
      setIndex(target);
      list.current?.scrollToIndex({ index: target, animated: true });
      onPage(target);
    },
    [count, onPage],
  );
  pager.current = (delta) => go(current.current + delta);
  useEffect(() => onPage(start), []);
  const pages = useMemo(() => Array.from({ length: count }, (_, value) => value), [count]);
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
        if (next !== current.current) {
          current.current = next;
          setIndex(next);
          onPage(next);
        }
      }}
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="image"
          accessibilityLabel={`Page ${item + 1}`}
          focusable={false}
          onPress={(event) => {
            const x = event.nativeEvent.locationX;
            if (x < width * 0.3) go(current.current + (rightToLeft ? 1 : -1));
            else if (x > width * 0.7) go(current.current + (rightToLeft ? -1 : 1));
            else onCenter();
          }}
        >
          {Math.abs(item - index) <= 2 ? (
            <PageImage load={page(item, width, height)} width={width} height={height} />
          ) : (
            <View style={{ width, height }} />
          )}
        </Pressable>
      )}
    />
  );
}

type Block = { heading: boolean; text: string; section: number };

function useBookText(api: Api, book: Book, file: BookFile, enabled: boolean) {
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    api
      .request<BookText>(`${bookFileUrl(book.id, file.id)}/text`)
      .then((text) => {
        if (!active) return;
        setBlocks(
          text.sections.flatMap((section, index) =>
            section.blocks.map((block) => ({ ...block, section: index })),
          ),
        );
      })
      .catch((error: unknown) => active && setProblem(message(error)));
    return () => {
      active = false;
    };
  }, [api, book.id, file.id, enabled]);
  return { blocks, problem };
}

function TextReader({
  blocks,
  start,
  size,
  onLocation,
  scroller,
  onCenter,
  onAssist,
}: {
  blocks: Block[];
  start: { locator: string | null; fraction: number };
  size: number;
  onLocation: (index: number, total: number) => void;
  scroller: RefObject<((delta: number) => void) | null>;
  onCenter: () => void;
  onAssist?: (index: number) => void;
}) {
  const { theme } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<Block>>(null);
  const offset = useRef(0);
  const initial = useMemo(() => {
    if (!blocks.length) return 0;
    const saved = start.locator?.match(/^text:(\d+)$/);
    const index = saved ? Number(saved[1]) : Math.floor(start.fraction * blocks.length);
    return Math.min(blocks.length - 1, Math.max(0, index));
  }, [blocks, start]);
  scroller.current = (delta) =>
    list.current?.scrollToOffset({
      offset: Math.max(0, offset.current + delta * height * 0.85),
      animated: true,
    });
  const viewable = useRef(
    ({ viewableItems }: { viewableItems: { index?: number | null; isViewable: boolean }[] }) => {
      const first = viewableItems.find((token) => token.isViewable)?.index;
      if (first != null) onLocationRef.current(first, blocksRef.current.length);
    },
  );
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const onLocationRef = useRef(onLocation);
  onLocationRef.current = onLocation;
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      ref={list}
      data={blocks}
      keyExtractor={(_, index) => String(index)}
      initialNumToRender={Math.min(blocks.length, initial + 20)}
      onLayout={() => {
        if (initial > 0) list.current?.scrollToIndex({ index: initial, animated: false });
      }}
      onScrollToIndexFailed={(info) => {
        list.current?.scrollToOffset({
          offset: info.averageItemLength * info.index,
          animated: false,
        });
        setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: false }), 100);
      }}
      onScroll={(event) => {
        offset.current = event.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={64}
      onViewableItemsChanged={viewable.current}
      viewabilityConfig={{ itemVisiblePercentThreshold: 10 }}
      contentContainerStyle={{
        paddingHorizontal: Platform.isTV ? 120 : 22,
        paddingTop: insets.top + (Platform.isTV ? 150 : 110),
        paddingBottom: insets.bottom + (Platform.isTV ? 150 : 110),
        maxWidth: 900,
        alignSelf: "center",
      }}
      renderItem={({ item, index }) => (
        <Text
          onPress={onCenter}
          onLongPress={onAssist && (() => onAssist(index))}
          style={{
            color: theme.colors.text,
            fontSize: item.heading ? size * 1.35 : size,
            lineHeight: (item.heading ? size * 1.35 : size) * 1.55,
            fontWeight: item.heading ? "700" : "400",
            fontFamily: Platform.OS === "android" ? "serif" : undefined,
            marginTop: item.heading ? size : 0,
            marginBottom: size * 0.75,
          }}
        >
          {item.text}
        </Text>
      )}
    />
  );
}

export function BookReader({
  api,
  book,
  file,
  editions,
  rightToLeft,
  onProgress,
  onEdition,
  onClose,
}: {
  api: Api;
  book: Book;
  file: BookFile;
  editions: readonly { language: string; file: BookFile }[];
  rightToLeft: boolean;
  onProgress: (progress: BookProgress) => void;
  onEdition: (file: string) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const progress = useProgress(api, book, file, onProgress);
  const [chrome, setChrome] = useState(true);
  const [position, setPosition] = useState("");
  const [count, setCount] = useState(file.reader === "pages" ? (file.pages ?? 0) : 0);
  const [size, setSize] = useState(Platform.isTV ? 26 : 19);
  const [problem, setProblem] = useState("");
  const [assisting, setAssisting] = useState<number | null>(null);
  const textual = file.reader !== "pages" && file.reader !== "pdf";
  const text = useBookText(api, book, file, textual);
  const assistant = useReaderAssistant(api, book, file) && textual;
  const reading = useRef(0);
  const pdf = useRef<Promise<string> | null>(null);
  const pager = useRef<((delta: number) => void) | null>(null);
  const insets = useSafeAreaInsets();
  const start = useMemo(
    () => ({
      locator: resumeLocator(book.progress, file),
      fraction: book.progress?.finished ? 0 : (book.progress?.fraction ?? 0),
    }),
    [],
  );
  const version = `${file.id}:${file.size}`;
  const close = useCallback(() => {
    progress.flush();
    onClose();
  }, [progress, onClose]);
  const switchEdition = () => {
    const current = editions.findIndex((edition) => edition.language === file.language);
    const next = editions[(current + 1) % editions.length]!;
    const location = progress.last.current;
    if (location)
      onProgress({
        file_id: file.id,
        locator: location.locator,
        fraction: location.fraction,
        finished: false,
        updated_at: new Date().toISOString(),
      });
    onEdition(next.file.id);
  };
  useEffect(() => {
    if (file.reader !== "pdf") return;
    pdf.current = Media.bookResource(bookFileUrl(book.id, file.id), version);
    pdf.current
      .then((path) => Media.pdfPage(path, 0, 400))
      .then((result) => setCount((JSON.parse(result) as { pages: number }).pages))
      .catch((error: unknown) => setProblem(message(error)));
  }, [book.id, file.id, file.reader, version]);
  useTVEventHandler((event) => {
    if (assisting !== null) return;
    if (event.eventType === "select" || event.eventType === "playPause")
      setChrome((value) => !value);
    if (event.eventType === "left")
      pager.current?.(rightToLeft && file.reader === "pages" ? 1 : -1);
    if (event.eventType === "right")
      pager.current?.(rightToLeft && file.reader === "pages" ? -1 : 1);
    if (textual) {
      if (event.eventType === "down") pager.current?.(1);
      if (event.eventType === "up") pager.current?.(-1);
    }
  });
  const page = useCallback(
    (index: number, width: number) => () =>
      file.reader === "pdf"
        ? pdf.current!.then((path) =>
            Media.pdfPage(path, index, Math.min(2048, Math.round(width * 1.5))).then(
              (result) => (JSON.parse(result) as { uri: string }).uri,
            ),
          )
        : Media.bookResource(bookPageUrl(book.id, file.id, index), version),
    [book.id, file.id, file.reader, version],
  );
  const paged = (index: number) => {
    setPosition(`Page ${index + 1} of ${count}`);
    progress.record({
      locator: String(file.reader === "pdf" ? index + 1 : index),
      fraction: count > 1 ? index / (count - 1) : 1,
      atEnd: index >= count - 1,
      position: `Page ${index + 1} of ${count}`,
    });
  };
  const initialPage = Math.min(
    Math.max(0, count - 1),
    /^\d+$/.test(start.locator ?? "")
      ? file.reader === "pdf"
        ? Number(start.locator) - 1
        : Number(start.locator)
      : Math.round(start.fraction * Math.max(0, count - 1)),
  );
  const subtitle = book.series
    ? [book.series, volumeLabel(book.volume)].filter(Boolean).join(" · ")
    : book.authors.join(", ");
  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      <View
        accessibilityViewIsModal
        style={{
          flex: 1,
          backgroundColor: file.reader === "pages" ? "#111113" : theme.colors.background,
        }}
      >
        {problem || text.problem ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16 }}>
            <Text>{problem || text.problem}</Text>
            <Button title="Close" action={close} />
          </View>
        ) : !textual ? (
          count > 0 ? (
            <Pager
              count={count}
              start={initialPage}
              rightToLeft={rightToLeft && file.reader === "pages"}
              page={page}
              onPage={paged}
              onCenter={() => setChrome((value) => !value)}
              pager={pager}
            />
          ) : (
            <ActivityIndicator size="large" style={{ flex: 1 }} />
          )
        ) : !text.blocks ? (
          <ActivityIndicator size="large" style={{ flex: 1 }} />
        ) : (
          <TextReader
            blocks={text.blocks}
            start={start}
            size={size}
            scroller={pager}
            onCenter={() => setChrome((value) => !value)}
            onAssist={assistant && !Platform.isTV ? setAssisting : undefined}
            onLocation={(index, total) => {
              reading.current = index;
              const percent = Math.round((index / Math.max(1, total - 1)) * 100);
              setPosition(`${percent}%`);
              progress.record({
                locator: `text:${index}`,
                fraction: total > 1 ? index / (total - 1) : 1,
                atEnd: index >= total - 2,
                position: `${percent}%`,
              });
            }}
          />
        )}
        {chrome && (
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              padding: Platform.isTV ? 24 : 12,
              paddingTop: Math.max(Platform.isTV ? 24 : 12, insets.top + 8),
              backgroundColor: theme.colors.surface,
            }}
          >
            <Button title="Close" action={close} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontWeight: "700" }}>
                {book.title}
              </Text>
              {subtitle && (
                <Text numberOfLines={1} style={{ color: theme.colors.muted, fontSize: 14 }}>
                  {subtitle}
                </Text>
              )}
            </View>
            {editions.length > 1 && file.language && (
              <Button
                title={languageName(file.language) || file.language}
                label="Language"
                action={switchEdition}
              />
            )}
            {textual && (
              <>
                {assistant && text.blocks && (
                  <Button title="AI" action={() => setAssisting(reading.current)} />
                )}
                <Button
                  title="A−"
                  label="Smaller text"
                  action={() => setSize((value) => Math.max(14, value - 2))}
                />
                <Button
                  title="A+"
                  label="Larger text"
                  action={() => setSize((value) => Math.min(40, value + 2))}
                />
              </>
            )}
          </View>
        )}
        {chrome && (
          <View
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              padding: Platform.isTV ? 24 : 12,
              paddingBottom: Math.max(Platform.isTV ? 24 : 12, insets.bottom + 8),
              backgroundColor: theme.colors.surface,
            }}
          >
            <Button title="Previous" action={() => pager.current?.(-1)} />
            <Text
              numberOfLines={1}
              style={{ flex: 1, textAlign: "center", color: theme.colors.muted }}
            >
              {position}
            </Text>
            <Button title="Next" action={() => pager.current?.(1)} />
          </View>
        )}
        {assisting !== null && text.blocks && (
          <ReaderAssistant
            api={api}
            book={book}
            file={file}
            blocks={text.blocks}
            start={assisting}
            close={() => setAssisting(null)}
          />
        )}
      </View>
    </Modal>
  );
}
