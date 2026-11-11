import { useEffect, useRef, useState } from "react";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import type { ReaderSelection } from "./engine";
import {
  translationLanguages,
  type AssistanceResult,
  type AssistanceTask,
} from "@foxytail/features";
import { languageName } from "./assistant";

function Answer({ result }: { result: AssistanceResult }) {
  if (result.state === "loading") return <Spinner label="Thinking" />;
  if (result.state === "failed")
    return (
      <p className="reader-answer-error" role="alert">
        {result.error}
      </p>
    );
  return (
    <div className="reader-answer-text">
      {result.answer
        .split(/\n\s*\n/)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean)
        .map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
    </div>
  );
}

export function SelectionActions({
  selection,
  onAsk,
}: {
  selection: ReaderSelection;
  onAsk: (task: "explain" | "translate") => void;
}) {
  const below = selection.top < 80;
  return (
    <div
      className="reader-selection"
      role="toolbar"
      aria-label="Selected text"
      data-below={below || undefined}
      style={{ left: selection.left, top: below ? selection.bottom : selection.top }}
    >
      <button type="button" onClick={() => onAsk("explain")}>
        <Icon name="info" />
        Explain
      </button>
      <button type="button" onClick={() => onAsk("translate")}>
        <Icon name="languages" />
        Translate
      </button>
    </div>
  );
}

export function SelectionAnswer({
  quote,
  result,
  language,
  onLanguage,
  onClose,
}: {
  quote: string;
  result: AssistanceResult;
  language: string;
  onLanguage: (language: string) => void;
  onClose: () => void;
}) {
  return (
    <section className="reader-answer" aria-label="Answer" aria-live="polite">
      <header>
        <blockquote>{quote.length > 160 ? `${quote.slice(0, 157)}…` : quote}</blockquote>
        <button type="button" className="reader-icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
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
      <Answer result={result} />
    </section>
  );
}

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
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const busy = result?.state === "loading";
  return (
    <aside className="reader-panel reader-assistant" aria-label="AI">
      <header>
        <h2>AI</h2>
        <button type="button" className="reader-icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="reader-assistant-body">
        <div className="reader-assistant-actions">
          <button ref={first} type="button" disabled={busy} onClick={() => onAsk("recap")}>
            Story so far
          </button>
          <button type="button" disabled={busy} onClick={() => onAsk("chapter")}>
            This chapter
          </button>
        </div>
        <form
          className="reader-assistant-question"
          onSubmit={(event) => {
            event.preventDefault();
            if (question.trim()) onAsk("question", question.trim());
          }}
        >
          <label>
            Ask about the book
            <input
              value={question}
              maxLength={500}
              enterKeyHint="send"
              onChange={(event) => setQuestion(event.target.value)}
            />
          </label>
          <button type="submit" disabled={busy || !question.trim()}>
            Ask
          </button>
        </form>
        {result && <Answer result={result} />}
      </div>
    </aside>
  );
}
