import { useCallback, useEffect, useRef, useState } from "react";
import { serverCapabilities, type Api } from "@foxytail/sdk";
import type { Book, BookFile } from "@foxytail/contracts";
import {
  askBookAssistant,
  bookAssistantScope,
  preferredTranslationLanguage,
  translationLanguages,
  type AssistanceQuestion,
  type AssistanceResult,
} from "@foxytail/features";

const translationKey = "foxytail.reader.translation";

export function answerLanguage() {
  return navigator.language || "en";
}

export function languageName(code: string) {
  return new Intl.DisplayNames([answerLanguage()], { type: "language" }).of(code) ?? code;
}

export function useTranslationLanguage() {
  const [language, setLanguage] = useState(() => {
    const saved = localStorage.getItem(translationKey);
    return saved && translationLanguages.includes(saved)
      ? saved
      : preferredTranslationLanguage(answerLanguage());
  });
  const choose = useCallback((next: string) => {
    localStorage.setItem(translationKey, next);
    setLanguage(next);
  }, []);
  return [language, choose] as const;
}

export function useAssistantAvailable(api: Api, book: Book, file: BookFile) {
  const [available, setAvailable] = useState(false);
  const eligible = bookAssistantScope(book, file, true).selection;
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
  return bookAssistantScope(book, file, available);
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
    async (question: AssistanceQuestion) => {
      const current = ++generation.current;
      setResult({ task: question.task, state: "loading" });
      const answered = await askBookAssistant(
        api,
        book.id,
        file.id,
        question,
        () => current === generation.current,
      );
      if (answered) setResult(answered);
    },
    [api, book.id, file.id],
  );
  const clear = useCallback(() => {
    generation.current += 1;
    setResult(null);
  }, []);
  return { result, ask, clear };
}
