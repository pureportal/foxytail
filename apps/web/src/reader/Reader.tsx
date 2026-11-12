import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { Api } from "@foxytail/sdk";
import type { Book, BookFile, BookProgress } from "@foxytail/contracts";
import { languageName, resumeLocator, saveBookProgress, volumeLabel } from "@foxytail/features";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import type { ContentsEntry, ReaderEngine, ReaderLocation, ReaderSelection } from "./engine";
import type { AssistanceTask } from "@foxytail/features";
import {
  answerLanguage,
  useAssistantAvailable,
  useBookAssistant,
  useTranslationLanguage,
} from "./assistant";
import { AssistantPanel, SelectionActions, SelectionAnswer } from "./ReaderAssistant";
import { ComicView } from "./ComicView";
import { ReaderContents } from "./ReaderContents";
import { ReaderSettings } from "./ReaderSettings";
import { useReaderPreferences, useReadingDirection } from "./preferences";
import { readerThemes } from "./themes";
import "./reader.css";

const EpubView = lazy(() => import("./EpubView").then(({ EpubView }) => ({ default: EpubView })));
const PdfView = lazy(() => import("./PdfView").then(({ PdfView }) => ({ default: PdfView })));

type Panel = "contents" | "settings" | "assistant" | null;
type Asked = { text: string; context: string; top: number };

export function Reader({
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
  const [preferences, setPreferences] = useReaderPreferences();
  const [direction, setDirection] = useReadingDirection(book.id, rightToLeft);
  const [engine, setEngine] = useState<ReaderEngine | null>(null);
  const [location, setLocation] = useState<ReaderLocation | null>(null);
  const [contents, setContents] = useState<ContentsEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [chrome, setChrome] = useState(true);
  const [scrub, setScrub] = useState<number | null>(null);
  const [selection, setSelection] = useState<ReaderSelection | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [translation, setTranslation] = useTranslationLanguage();
  const assistant = useAssistantAvailable(api, book, file);
  const selectionAnswer = useBookAssistant(api, book, file);
  const readingAnswer = useBookAssistant(api, book, file);
  const root = useRef<HTMLDivElement>(null);
  const hide = useRef<number | undefined>(undefined);
  const pending = useRef<ReaderLocation | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const initial = useRef(resumeLocator(book.progress, file));
  const closeAnswer = useCallback(() => {
    selectionAnswer.clear();
    setAsked(null);
    latest.current.engine?.deselect?.();
  }, [selectionAnswer.clear]);
  const deselect = useCallback(() => {
    setSelection(null);
    latest.current.engine?.deselect?.();
  }, []);
  const latest = useRef({ onProgress, engine, panel, onClose, asked, closeAnswer, selection });
  latest.current = { onProgress, engine, panel, onClose, asked, closeAnswer, selection };
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const next = pending.current;
    pending.current = null;
    if (!next) return;
    void saveBookProgress(api, book.id, {
      file_id: file.id,
      locator: next.locator,
      fraction: next.atEnd ? 1 : next.fraction,
      finished: next.atEnd,
    })
      .then((progress) => latest.current.onProgress(progress))
      .catch(() => undefined);
  }, [api, book.id, file.id]);
  const showChrome = useCallback(() => {
    setChrome(true);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => {
      if (!latest.current.panel && !root.current?.querySelector(".reader-chrome:focus-within"))
        setChrome(false);
    }, 3500);
  }, []);
  const close = useCallback(() => {
    flush();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    latest.current.onClose();
  }, [flush]);
  const switchEdition = (language: string) => {
    const target = editions.find((edition) => edition.language === language)?.file;
    if (!target) return;
    if (location)
      onProgress({
        file_id: file.id,
        locator: location.locator,
        fraction: location.fraction,
        finished: false,
        updated_at: new Date().toISOString(),
      });
    onEdition(target.id);
  };
  const key = useCallback(
    (event: KeyboardEvent) => {
      const engine = latest.current.engine;
      if (event.key === "Escape") {
        event.preventDefault();
        if (latest.current.panel) setPanel(null);
        else if (latest.current.selection) deselect();
        else if (latest.current.asked) latest.current.closeAnswer();
        else close();
        return;
      }
      if (latest.current.panel || event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.target as Element | null)?.closest?.("input, select, textarea, button")) {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        if ((event.target as Element).closest("input")) return;
      }
      const actions: Record<string, () => void> = {
        ArrowLeft: () => engine?.turn("left"),
        ArrowRight: () => engine?.turn("right"),
        PageDown: () => engine?.step(1),
        PageUp: () => engine?.step(-1),
        " ": () => engine?.step(event.shiftKey ? -1 : 1),
        Home: () => engine?.seek(0),
        End: () => engine?.seek(1),
        Enter: showChrome,
      };
      const action = actions[event.key];
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      action();
    },
    [close, deselect, showChrome],
  );
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    root.current?.focus();
    document.documentElement.dataset.reading = "true";
    showChrome();
    return () => {
      delete document.documentElement.dataset.reading;
      window.clearTimeout(hide.current);
      if (previous?.isConnected) previous.focus();
    };
  }, [showChrome]);
  useEffect(() => {
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [key]);
  useEffect(() => {
    const save = () => flush();
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", save);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", save);
      flush();
    };
  }, [flush]);
  const located = useCallback(
    (next: ReaderLocation) => {
      setLocation(next);
      setSelection(null);
      if (initial.current !== null && next.locator === initial.current) return;
      initial.current = null;
      pending.current = next;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 1500);
    },
    [flush],
  );
  const engineProps = {
    api,
    book,
    file,
    locator: initial.current,
    fraction: book.progress?.finished ? 0 : (book.progress?.fraction ?? 0),
    preferences,
    direction,
    onReady: setEngine,
    onLocation: located,
    onContents: setContents,
    onKey: key,
    onCenterTap: () => (chrome ? setChrome(false) : showChrome()),
    onSelection: setSelection,
    onError: setError,
  };
  const askAboutSelection = (
    target: Asked,
    task: "explain" | "translate",
    language = translation,
  ) => {
    setAsked(target);
    setSelection(null);
    void selectionAnswer.ask({
      task,
      language: task === "translate" ? language : answerLanguage(),
      text: target.text,
      context: target.context,
    });
  };
  const askAboutReading = (task: AssistanceTask, question?: string) =>
    void readingAnswer.ask({
      task,
      language: answerLanguage(),
      fraction: location?.fraction ?? 0,
      ...(question ? { question } : {}),
    });
  const theme = readerThemes[preferences.theme];
  const fraction = scrub ?? location?.fraction ?? 0;
  const subtitle = book.series
    ? [book.series, volumeLabel(book.volume)].filter(Boolean).join(" · ")
    : book.authors.join(", ");
  const style = useMemo(
    () =>
      ({
        "--reader-background": theme.background,
        "--reader-color": theme.color,
      }) as CSSProperties,
    [theme],
  );
  return (
    <div
      ref={root}
      className="reader"
      role="dialog"
      aria-modal="true"
      aria-label={book.title}
      tabIndex={-1}
      data-chrome={chrome || Boolean(panel) || undefined}
      data-dark={theme.dark || undefined}
      data-reader={file.reader}
      style={style}
      onMouseMove={showChrome}
    >
      <header className="reader-chrome reader-top">
        <button type="button" className="reader-icon" aria-label="Close book" onClick={close}>
          <Icon name="back" />
        </button>
        <div className="reader-title">
          <strong>{book.title}</strong>
          <span>{location?.chapter ?? subtitle}</span>
        </div>
        {editions.length > 1 && file.language && (
          <select
            className="reader-language"
            aria-label="Language"
            value={file.language}
            onChange={(event) => switchEdition(event.target.value)}
          >
            {editions.map((edition) => (
              <option key={edition.language} value={edition.language}>
                {languageName(edition.language) || edition.language}
              </option>
            ))}
          </select>
        )}
        {contents.length > 0 && (
          <button
            type="button"
            className="reader-icon"
            aria-label={file.reader === "pages" ? "Pages" : "Contents"}
            aria-pressed={panel === "contents"}
            onClick={() => setPanel(panel === "contents" ? null : "contents")}
          >
            <Icon name="contents" />
          </button>
        )}
        {assistant.reading && (
          <button
            type="button"
            className="reader-icon"
            aria-label="AI"
            aria-pressed={panel === "assistant"}
            onClick={() => setPanel(panel === "assistant" ? null : "assistant")}
          >
            <Icon name="sparkles" />
          </button>
        )}
        <button
          type="button"
          className="reader-icon"
          aria-label="Reading settings"
          aria-pressed={panel === "settings"}
          onClick={() => setPanel(panel === "settings" ? null : "settings")}
        >
          <Icon name="typography" />
        </button>
        {document.fullscreenEnabled && (
          <button
            type="button"
            className="reader-icon"
            aria-label="Full screen"
            onClick={() =>
              void (
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : root.current?.requestFullscreen()
              )?.catch(() => undefined)
            }
          >
            <Icon name="fullscreen" />
          </button>
        )}
      </header>
      <main className="reader-stage">
        {error ? (
          <div className="reader-error" role="alert">
            <p>{error}</p>
            <button type="button" onClick={close}>
              Close
            </button>
          </div>
        ) : (
          <>
            <Suspense fallback={null}>
              {file.reader === "reflowable" && <EpubView {...engineProps} />}
              {file.reader === "pdf" && <PdfView {...engineProps} />}
              {file.reader === "pages" && <ComicView {...engineProps} />}
            </Suspense>
            {!location && (
              <div className="reader-loading">
                <Spinner label="Opening book" large />
              </div>
            )}
          </>
        )}
      </main>
      {engine && (
        <>
          <button
            type="button"
            className="reader-turn reader-turn-left"
            aria-label={
              file.reader === "pages" && direction === "rtl" ? "Next page" : "Previous page"
            }
            tabIndex={-1}
            onClick={() => engine.turn("left")}
          >
            <Icon name="chevronLeft" />
          </button>
          <button
            type="button"
            className="reader-turn reader-turn-right"
            aria-label={
              file.reader === "pages" && direction === "rtl" ? "Previous page" : "Next page"
            }
            tabIndex={-1}
            onClick={() => engine.turn("right")}
          >
            <Icon name="chevronRight" />
          </button>
        </>
      )}
      <footer className="reader-chrome reader-bottom">
        <span className="reader-position">{location?.position ?? ""}</span>
        <input
          type="range"
          className="reader-progress"
          aria-label="Reading position"
          min={0}
          max={1000}
          step={1}
          dir={file.reader === "pages" ? direction : undefined}
          disabled={!engine}
          value={Math.round(fraction * 1000)}
          aria-valuetext={location?.position ?? `${Math.round(fraction * 100)}%`}
          onChange={(event) => setScrub(Number(event.target.value) / 1000)}
          onPointerUp={() => {
            if (scrub !== null) engine?.seek(scrub);
            setScrub(null);
          }}
          onKeyUp={() => {
            if (scrub !== null) engine?.seek(scrub);
            setScrub(null);
          }}
        />
        <span className="reader-percent">{Math.round(fraction * 100)}%</span>
      </footer>
      {panel === "contents" && (
        <ReaderContents
          api={api}
          book={book}
          file={file}
          entries={contents}
          current={location}
          onOpen={(target) => {
            engine?.open(target);
            setPanel(null);
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {selection && !panel && (
        <SelectionActions
          selection={selection}
          onAsk={
            assistant.selection
              ? (task) =>
                  askAboutSelection(
                    { text: selection.text, context: selection.context, top: selection.top },
                    task,
                  )
              : undefined
          }
          onClose={deselect}
        />
      )}
      {asked && selectionAnswer.result && (
        <SelectionAnswer
          quote={asked.text}
          placement={asked.top > window.innerHeight / 2 ? "top" : "bottom"}
          result={selectionAnswer.result}
          language={translation}
          onTask={(task) => askAboutSelection(asked, task)}
          onLanguage={(language) => {
            setTranslation(language);
            askAboutSelection(asked, "translate", language);
          }}
          onClose={closeAnswer}
        />
      )}
      {panel === "assistant" && (
        <AssistantPanel
          result={readingAnswer.result}
          onAsk={askAboutReading}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "settings" && (
        <ReaderSettings
          reader={file.reader}
          preferences={preferences}
          direction={direction}
          onChange={setPreferences}
          onDirection={setDirection}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  );
}
