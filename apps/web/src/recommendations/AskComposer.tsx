import { useState } from "react";
import { Icon } from "../Icon";
import "./ask.css";

export function AskComposer({
  label,
  placeholder,
  disabled,
  initial = "",
  onAsk,
}: {
  label: string;
  placeholder: string;
  disabled: boolean;
  initial?: string;
  onAsk: (question: string) => void;
}) {
  const [question, setQuestion] = useState(initial);
  return (
    <form
      className="ask-composer"
      onSubmit={(event) => {
        event.preventDefault();
        const text = question.trim();
        if (!text || disabled) return;
        onAsk(text);
        setQuestion("");
      }}
    >
      <Icon name="sparkles" />
      <label className="sr-only" htmlFor="ask-question">
        {label}
      </label>
      <input
        id="ask-question"
        value={question}
        maxLength={500}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(event) => setQuestion(event.target.value)}
      />
      <button
        type="submit"
        className="ask-send"
        aria-label="Ask"
        disabled={disabled || !question.trim()}
      >
        <Icon name="arrowUp" />
      </button>
    </form>
  );
}
