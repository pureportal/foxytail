import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Modal, Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { get_book_text, type Api } from "@foxytail/sdk";
import type { Book, BookFile, BookProgress } from "@foxytail/contracts";
import {
  ReadingPace,
  languageName,
  message,
  readingTimeLeft,
  resumeLocator,
} from "@foxytail/features";
import { Button, IconButton } from "../controls";
import { usePalette } from "../palette";
import { Text } from "../ThemedText";
import { textStyles } from "../typography";
import { ImagePages } from "./ImagePages";
import { ReaderAssistant, useReaderAssistant, type ReaderPassage } from "./ReaderAssistant";
import { ReaderContents } from "./ReaderContents";
import type { ReaderSelectAction } from "./ReaderPage";
import { ReaderScrubber } from "./ReaderScrubber";
import { ReaderSettings } from "./ReaderSettings";
import type { ReaderEngine, ReaderLocation } from "./readerEngine";
import { readerThemes, useReaderPreferences } from "./readerPreferences";
import { TextPages } from "./TextPages";
import { textBook, type TextBook } from "./textBook";
import { useBookProgress } from "./useBookProgress";

export const androidReadable = (file: BookFile) =>
  file.available &&
  (file.reader === "pages" ||
    file.reader === "pdf" ||
    ["epub", "fb2", "fbz", "txt"].includes(file.format));

type Panel =
  | { kind: "contents" }
  | { kind: "settings" }
  | {
      kind: "assistant";
      selection: ReaderPassage | null;
      initial: ReaderSelectAction | null;
      page: ReaderPassage | null;
    };

function useTextBook(api: Api, book: Book, file: BookFile, enabled: boolean) {
  const [text, setText] = useState<TextBook | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    get_book_text(api, { id: book.id }, { file: file.id }).then(
      (source) => active && setText(textBook(source)),
      (error: unknown) => active && setProblem(message(error)),
    );
    return () => {
      active = false;
    };
  }, [api, book.id, file.id, enabled]);
  return { text, problem };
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
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [preferences, update] = useReaderPreferences();
  const progress = useBookProgress(api, book, file, onProgress);
  const pace = useMemo(() => new ReadingPace(), []);
  const textual = file.reader !== "pages" && file.reader !== "pdf";
  const { text, problem: textProblem } = useTextBook(api, book, file, textual);
  const scope = useReaderAssistant(api, file);
  const [problem, setProblem] = useState("");
  const [chrome, setChrome] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [location, setLocation] = useState<ReaderLocation | null>(null);
  const engine = useRef<ReaderEngine | null>(null);
  const start = useMemo(
    () => ({
      locator: resumeLocator(book.progress, file),
      fraction: book.progress?.finished ? 0 : (book.progress?.fraction ?? 0),
    }),
    [],
  );
  const close = useCallback(() => {
    progress.flush();
    onClose();
  }, [progress, onClose]);
  const located = useCallback(
    (next: ReaderLocation) => {
      pace.record(next.fraction, Date.now());
      setLocation(next);
      progress.record(next);
    },
    [pace, progress],
  );
  const toggle = useCallback(() => setChrome((value) => !value), []);
  const chooseEdition = (edition: string) => {
    const last = progress.last.current;
    if (last)
      onProgress({
        fileId: file.id,
        locator: last.locator,
        fraction: last.fraction,
        finished: false,
        updatedAt: new Date().toISOString(),
      });
    onEdition(edition);
  };
  const editionOptions = editions.map((edition) => ({
    id: edition.file.id,
    label: languageName(edition.language) || edition.language,
  }));
  const pagesDirection = file.reader === "pages";
  const rtl =
    pagesDirection &&
    (preferences?.direction === "auto" ? rightToLeft : preferences?.direction === "rtl");
  const theme = preferences && textual ? readerThemes[preferences.theme] : null;
  const failure = problem || textProblem;
  const minutesLeft = location ? pace.minutesLeft(location.fraction) : null;
  const active = !chrome && !panel;
  const displayable = textual || pagesDirection || editionOptions.length > 1;
  const chapters = text?.chapters ?? [];
  const bar = {
    position: "absolute",
    left: 0,
    right: 0,
    gap: 10,
    paddingHorizontal: Platform.isTV ? 40 : 12,
    backgroundColor: palette.surface,
  } as const;
  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => (Platform.isTV && chrome ? setChrome(false) : close())}
    >
      <View
        accessibilityViewIsModal
        style={{ flex: 1, backgroundColor: theme?.background ?? "#111113" }}
      >
        {failure ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16 }}>
            <Text style={{ color: "#e3ded5" }}>{failure}</Text>
            <Button title="Close" preferredFocus action={close} />
          </View>
        ) : !preferences || (textual && !text) ? (
          <ActivityIndicator size="large" color={palette.accent} style={{ flex: 1 }} />
        ) : text ? (
          <TextPages
            book={text}
            locator={start.locator}
            fraction={start.fraction}
            preferences={preferences}
            language={file.language ?? ""}
            active={active}
            assistant={scope.selection}
            onReady={(ready) => (engine.current = ready)}
            onLocation={located}
            onMenu={toggle}
            onSelect={(selection) =>
              setPanel({
                kind: "assistant",
                selection: { text: selection.text, context: selection.context },
                initial: selection.action,
                page: null,
              })
            }
          />
        ) : (
          <ImagePages
            book={book}
            file={file}
            locator={start.locator}
            fraction={start.fraction}
            rightToLeft={rtl}
            blocked={!active}
            onReady={(ready) => (engine.current = ready)}
            onLocation={located}
            onMenu={toggle}
            onError={setProblem}
          />
        )}
        {chrome && !failure && (
          <View
            style={[
              bar,
              {
                top: 0,
                flexDirection: "row",
                alignItems: "center",
                paddingTop: insets.top + (Platform.isTV ? 20 : 8),
                paddingBottom: Platform.isTV ? 14 : 8,
              },
            ]}
          >
            <IconButton icon="back" label="Close book" action={close} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={[textStyles.label, { fontWeight: "700" }]}>
                {book.title}
              </Text>
              {location?.chapter && (
                <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
                  {location.chapter}
                </Text>
              )}
            </View>
            {scope.reading && textual && (
              <IconButton
                icon="sparkles"
                label="AI"
                action={() =>
                  setPanel({
                    kind: "assistant",
                    selection: null,
                    initial: null,
                    page: engine.current?.passage() ?? null,
                  })
                }
              />
            )}
            {chapters.length > 1 && (
              <IconButton
                icon="requests"
                label="Contents"
                action={() => setPanel({ kind: "contents" })}
              />
            )}
            {displayable && (
              <IconButton
                icon="text"
                label="Display"
                action={() => setPanel({ kind: "settings" })}
              />
            )}
          </View>
        )}
        {chrome && !failure && location && (
          <View
            style={[
              bar,
              {
                bottom: 0,
                paddingTop: Platform.isTV ? 14 : 6,
                paddingBottom: insets.bottom + (Platform.isTV ? 20 : 8),
              },
            ]}
          >
            <ReaderScrubber
              fraction={location.fraction}
              position={location.position}
              timeLeft={minutesLeft === null ? null : readingTimeLeft(minutesLeft)}
              step={engine.current?.step ?? 0.01}
              seek={(value) => engine.current?.seek(value)}
            />
          </View>
        )}
        {panel?.kind === "contents" && (
          <ReaderContents
            chapters={chapters}
            current={location?.chapterIndex ?? null}
            open={(chapter) => {
              engine.current?.open(chapter);
              setChrome(false);
            }}
            close={() => setPanel(null)}
          />
        )}
        {panel?.kind === "settings" && preferences && (
          <ReaderSettings
            preferences={preferences}
            text={textual}
            direction={pagesDirection}
            editions={editionOptions}
            edition={file.id}
            update={update}
            choose={chooseEdition}
            close={() => setPanel(null)}
          />
        )}
        {panel?.kind === "assistant" && (
          <ReaderAssistant
            api={api}
            book={book}
            file={file}
            selection={panel.selection}
            initial={panel.initial}
            page={panel.page}
            fraction={location?.fraction ?? 0}
            reading={scope.reading}
            close={() => setPanel(null)}
          />
        )}
      </View>
    </Modal>
  );
}
