import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  books_assistant_answer,
  books_assistant_ask,
  serverCapabilities,
  type Api,
} from "@foxytail/sdk";
import type { Book, BookFile, components } from "@foxytail/contracts";
import { message } from "@foxytail/features";

export type AssistanceTask = components["schemas"]["AssistanceTask"];

export type AssistanceResult =
  | { task: AssistanceTask; state: "loading" }
  | { task: AssistanceTask; state: "done"; answer: string }
  | { task: AssistanceTask; state: "failed"; error: string };

type Question = {
  task: AssistanceTask;
  language: string;
  text?: string;
  context?: string;
  question?: string;
  fraction?: number;
};

const textFormats = ["epub", "fb2", "fbz", "txt"];
const translationKey = "foxytail.reader.translation";
export const translationLanguages = [
  "en",
  "de",
  "fr",
  "es",
  "it",
  "pt",
  "nl",
  "pl",
  "cs",
  "sv",
  "da",
  "nb",
  "fi",
  "el",
  "tr",
  "ru",
  "uk",
  "ar",
  "he",
  "hi",
  "zh",
  "ja",
  "ko",
];

export function answerLanguage() {
  return navigator.language || "en";
}

export function languageName(code: string) {
  return new Intl.DisplayNames([answerLanguage()], { type: "language" }).of(code) ?? code;
}

export function useTranslationLanguage() {
  const [language, setLanguage] = useState(() => {
    const saved = localStorage.getItem(translationKey);
    const preferred = answerLanguage().split("-")[0]!.toLowerCase();
    return saved && translationLanguages.includes(saved)
      ? saved
      : translationLanguages.includes(preferred)
        ? preferred
        : "en";
  });
  const choose = useCallback((next: string) => {
    localStorage.setItem(translationKey, next);
    setLanguage(next);
  }, []);
  return [language, choose] as const;
}

export function useAssistantAvailable(api: Api, book: Book, file: BookFile) {
  const [available, setAvailable] = useState(false);
  const eligible = file.reader === "reflowable" && !book.protected;
  useEffect(() => {
    if (!eligible) return;
    let active = true;
    serverCapabilities(api).then(
      (capabilities) => active && setAvailable(capabilities.assistant),
      () => active && setAvailable(false),
    );
    return () => {
      active = false;
    };
  }, [api, eligible]);
  return {
    selection: eligible && available,
    reading: eligible && available && textFormats.includes(file.format),
  };
}

export function useBookAssistant(api: Api, book: Book, file: BookFile) {
  const [result, setResult] = useState<AssistanceResult | null>(null);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );
  const ask = useCallback(
    async (question: Question) => {
      const current = ++generation.current;
      const { task } = question;
      setResult({ task, state: "loading" });
      try {
        let response = await books_assistant_ask(
          api,
          { id: book.id },
          { ...question, file: file.id },
        );
        const started = Date.now();
        while (
          (response.state === "queued" || response.state === "running") &&
          Date.now() - started < 300_000
        ) {
          await new Promise((resolve) => window.setTimeout(resolve, 800));
          if (current !== generation.current) return;
          response = await books_assistant_answer(api, { id: book.id, request: response.id });
        }
        if (current !== generation.current) return;
        setResult(
          response.state === "done" && response.answer
            ? { task, state: "done", answer: response.answer }
            : {
                task,
                state: "failed",
                error: message(new ApiError(response.error ?? "assistant_failed", 200)),
              },
        );
      } catch (error) {
        if (current === generation.current)
          setResult({ task, state: "failed", error: message(error) });
      }
    },
    [api, book.id, file.id],
  );
  const clear = useCallback(() => {
    generation.current += 1;
    setResult(null);
  }, []);
  return { result, ask, clear };
}
