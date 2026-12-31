import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import { Dictation } from "@foxytail/features";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import { webSpeechRecorder } from "./speechRecorder";
import "./ask.css";

const voiceLabels = { idle: "Speak", listening: "Stop listening", transcribing: "Transcribing" };

function useDictation(api: Api, onHeard: (text: string) => void) {
  const button = useRef<HTMLButtonElement>(null);
  const heard = useRef(onHeard);
  heard.current = onHeard;
  const dictation = useMemo(
    () =>
      new Dictation(
        api,
        webSpeechRecorder((level) => button.current?.style.setProperty("--level", String(level))),
        (text) => heard.current(text),
      ),
    [api],
  );
  const state = useSyncExternalStore(dictation.subscribe, dictation.getSnapshot);
  useEffect(() => () => dictation.cancel(), [dictation]);
  const error = state.phase === "idle" ? state.error : null;
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => dictation.cancel(), 6_000);
    return () => window.clearTimeout(timer);
  }, [dictation, error]);
  useEffect(() => {
    if (state.phase !== "listening") return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dictation.cancel();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [dictation, state.phase]);
  return { dictation, state, error, button };
}

export function AskComposer({
  api,
  label,
  placeholder,
  disabled,
  voice,
  initial = "",
  onAsk,
}: {
  api: Api;
  label: string;
  placeholder: string;
  disabled: boolean;
  voice: boolean;
  initial?: string;
  onAsk: (question: string, spoken: boolean) => void;
}) {
  const inputId = useId();
  const [question, setQuestion] = useState(initial);
  const { dictation, state, error, button } = useDictation(api, (text) => {
    setQuestion("");
    onAsk(text, true);
  });
  const { phase } = state;
  return (
    <form
      className="ask-composer"
      data-listening={phase === "listening" || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        const text = question.trim();
        if (!text || disabled) return;
        onAsk(text, false);
        setQuestion("");
      }}
    >
      <Icon name="sparkles" />
      <label className="sr-only" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        value={question}
        maxLength={500}
        placeholder={phase === "listening" ? "Listening…" : placeholder}
        autoComplete="off"
        onChange={(event) => {
          setQuestion(event.target.value);
          if (error) dictation.cancel();
        }}
      />
      {voice && (
        <button
          ref={button}
          type="button"
          className="ask-voice"
          data-phase={phase}
          aria-label={voiceLabels[phase]}
          aria-pressed={phase === "listening"}
          disabled={(disabled && phase === "idle") || phase === "transcribing"}
          onClick={() => dictation.toggle()}
        >
          {phase === "transcribing" ? (
            <Spinner />
          ) : (
            <Icon
              name={phase === "listening" ? "stop" : "microphone"}
              filled={phase === "listening"}
            />
          )}
        </button>
      )}
      <button
        type="submit"
        className="ask-send"
        aria-label="Ask"
        disabled={disabled || !question.trim()}
      >
        <Icon name="arrowUp" />
      </button>
      {error && (
        <p className="ask-voice-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
