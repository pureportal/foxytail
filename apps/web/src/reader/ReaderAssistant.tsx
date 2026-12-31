import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import type { ReaderSelection } from "./engine";
import {
  translationLanguages,
  type AssistanceAnswer,
  type AssistanceResult,
  type AssistanceTask,
} from "@foxytail/features";
import { languageName } from "./assistant";

const kinds: Record<NonNullable<AssistanceAnswer["kind"]>, string> = {
  word: "Word",
  phrase: "Phrase",
  sentence: "Sentence",
  name: "Name",
  reference: "Reference",
};

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/\n\s*\n/)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean)
        .map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
    </>
  );
}

function Sources({ answer }: { answer: AssistanceAnswer }) {
  if (!answer.sources?.length) return null;
  return (
    <ul className="reader-answer-sources" aria-label="Sources">
      {answer.sources.map((source) => (
        <li key={source.url}>
          <a href={source.url} target="_blank" rel="noopener noreferrer">
            {source.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

function Explanation({ answer }: { answer: AssistanceAnswer }) {
  return (
    <div className="reader-answer-text">
      <p className="reader-answer-term">
        <strong>{answer.term}</strong>
        {answer.kind && <span>{kinds[answer.kind]}</span>}
      </p>
      {answer.meaning && <p>{answer.meaning}</p>}
      {answer.context && <p className="reader-answer-context">{answer.context}</p>}
      {answer.alternatives && answer.alternatives.length > 0 && (
        <ul className="reader-answer-alternatives" aria-label="Simpler words">
          {answer.alternatives.map((alternative) => (
            <li key={alternative}>{alternative}</li>
          ))}
        </ul>
      )}
      <Sources answer={answer} />
    </div>
  );
}

function Translation({ answer }: { answer: AssistanceAnswer }) {
  return (
    <div className="reader-answer-text">
      <p className="reader-answer-translation">{answer.translation}</p>
      {answer.alternatives && answer.alternatives.length > 0 && (
        <ul className="reader-answer-alternatives" aria-label="Other translations">
          {answer.alternatives.map((alternative) => (
            <li key={alternative}>{alternative}</li>
          ))}
        </ul>
      )}
      {answer.note && <p className="reader-answer-context">{answer.note}</p>}
    </div>
  );
}

function Answer({ result }: { result: AssistanceResult }) {
  if (result.state === "loading")
    return (
      <div className="section-loading">
        <Spinner label="Thinking" large />
      </div>
    );
  if (result.state === "failed")
    return (
      <p className="reader-answer-error" role="alert">
        {result.error}
      </p>
    );
  if (result.task === "explain") return <Explanation answer={result.answer} />;
  if (result.task === "translate") return <Translation answer={result.answer} />;
  return (
    <div className="reader-answer-text">
      <Paragraphs text={result.answer.text ?? ""} />
    </div>
  );
}

export function SelectionActions({
  selection,
  onAsk,
  onClose,
}: {
  selection: ReaderSelection;
  onAsk?: (task: "explain" | "translate") => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [left, setLeft] = useState(selection.left);
  const toolbar = useRef<HTMLDivElement>(null);
  const below = selection.top < 80;
  useLayoutEffect(() => {
    const half = (toolbar.current?.offsetWidth ?? 0) / 2;
    const margin = 8;
    setLeft(Math.min(Math.max(selection.left, half + margin), window.innerWidth - half - margin));
  }, [selection.left]);
  const copy = () =>
    void navigator.clipboard.writeText(selection.text).then(
      () => {
        setCopied(true);
        window.setTimeout(onClose, 600);
      },
      () => setCopied(false),
    );
  return (
    <div
      ref={toolbar}
      className="reader-selection"
      role="toolbar"
      aria-label="Selected text"
      data-below={below || undefined}
      style={{ left, top: below ? selection.bottom : selection.top }}
    >
      {onAsk && (
        <>
          <button type="button" onClick={() => onAsk("explain")}>
            <Icon name="info" />
            Explain
          </button>
          <button type="button" onClick={() => onAsk("translate")}>
            <Icon name="languages" />
            Translate
          </button>
        </>
      )}
      {window.isSecureContext && navigator.clipboard && (
        <button type="button" onClick={copy}>
          <Icon name={copied ? "check" : "copy"} />
          Copy
        </button>
      )}
    </div>
  );
}

export function SelectionAnswer({
  quote,
  placement,
  result,
  language,
  onTask,
  onLanguage,
  onClose,
}: {
  quote: string;
  placement: "top" | "bottom";
  result: AssistanceResult;
  language: string;
  onTask: (task: "explain" | "translate") => void;
  onLanguage: (language: string) => void;
  onClose: () => void;
}) {
  const shown =
    result.state !== "done"
      ? null
      : result.task === "explain"
        ? result.answer.term
        : result.task === "translate"
          ? result.answer.translation
          : null;
  const repeated = shown?.toLocaleLowerCase() === quote.toLocaleLowerCase();
  return (
    <section
      className="reader-answer"
      aria-label="Answer"
      aria-live="polite"
      data-placement={placement}
    >
      <header>
        <div className="segmented" role="group" aria-label="Answer">
          <button
            type="button"
            aria-pressed={result.task === "explain"}
            onClick={() => result.task !== "explain" && onTask("explain")}
          >
            Explain
          </button>
          <button
            type="button"
            aria-pressed={result.task === "translate"}
            onClick={() => result.task !== "translate" && onTask("translate")}
          >
            Translate
          </button>
        </div>
        {result.task === "translate" && (
          <select
            aria-label="Language"
            value={language}
            onChange={(event) => onLanguage(event.target.value)}
          >
            {translationLanguages.map((code) => (
              <option key={code} value={code}>
                {languageName(code)}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="reader-icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {!repeated && (
        <blockquote>{quote.length > 220 ? `${quote.slice(0, 217)}…` : quote}</blockquote>
      )}
      <Answer result={result} />
    </section>
  );
}

const readingTasks = [
  { task: "recap", label: "Story so far", icon: "book" },
  { task: "chapter", label: "This chapter", icon: "contents" },
] as const;

export function AssistantPanel({
  result,
  onAsk,
  onClose,
}: {
  result: AssistanceResult | null;
  onAsk: (task: AssistanceTask, question?: string) => void;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const busy = result?.state === "loading";
  const heading =
    result?.task === "question"
      ? asked
      : readingTasks.find((entry) => entry.task === result?.task)?.label;
  return (
    <aside className="reader-panel reader-assistant" aria-label="AI">
      <header>
        <h2 className="reader-assistant-title">
          <Icon name="sparkles" />
          AI
        </h2>
        <button type="button" className="reader-icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="reader-assistant-body">
        <div className="reader-assistant-actions">
          {readingTasks.map((entry, index) => (
            <button
              key={entry.task}
              ref={index === 0 ? first : undefined}
              type="button"
              aria-pressed={result?.task === entry.task}
              disabled={busy}
              onClick={() => onAsk(entry.task)}
            >
              <Icon name={entry.icon} />
              {entry.label}
            </button>
          ))}
        </div>
        <form
          className="reader-assistant-question"
          onSubmit={(event) => {
            event.preventDefault();
            const text = question.trim();
            if (!text) return;
            setAsked(text);
            setQuestion("");
            onAsk("question", text);
          }}
        >
          <label className="sr-only" htmlFor="reader-assistant-question">
            Ask about the book
          </label>
          <input
            id="reader-assistant-question"
            value={question}
            maxLength={500}
            enterKeyHint="send"
            placeholder="Ask about the book"
            onChange={(event) => setQuestion(event.target.value)}
          />
          <button
            type="submit"
            className="reader-assistant-send"
            aria-label="Ask"
            disabled={busy || !question.trim()}
          >
            <Icon name="arrowUp" />
          </button>
        </form>
        {result && (
          <section className="reader-assistant-answer" aria-live="polite" aria-busy={busy}>
            {heading && <h3 data-question={result.task === "question" || undefined}>{heading}</h3>}
            {busy ? (
              <div className="reader-assistant-thinking" role="status" aria-label="Thinking">
                <span />
                <span />
                <span />
              </div>
            ) : (
              <Answer result={result} />
            )}
          </section>
        )}
      </div>
    </aside>
  );
}
