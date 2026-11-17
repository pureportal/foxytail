import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Platform, ScrollView, View } from "react-native";
import { serverCapabilities, type Api } from "@foxytail/sdk";
import type { Book, BookFile } from "@foxytail/contracts";
import {
  askBookAssistant,
  bookAssistantScope,
  preferredTranslationLanguage,
  translationLanguages,
  type AssistanceAnswer,
  type AssistanceQuestion,
  type AssistanceResult,
  type AssistanceTask,
} from "@foxytail/features";
import { Choice } from "../Choice";
import { Button, Field, useStyles } from "../controls";
import { usePalette } from "../palette";
import { Text } from "../ThemedText";
import { ThemedModal } from "../ThemedModal";

const locale = Intl.DateTimeFormat().resolvedOptions().locale || "en";
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
const languageOptions = translationLanguages.map((code) => ({
  id: code,
  label: languageNames.of(code) ?? code,
}));
let translation = preferredTranslationLanguage(locale);

const kinds: Record<NonNullable<AssistanceAnswer["kind"]>, string> = {
  word: "Word",
  phrase: "Phrase",
  sentence: "Sentence",
  name: "Name",
  reference: "Reference",
};

export type ReaderPassage = { text: string; context: string };

export function useReaderAssistant(api: Api, file: BookFile) {
  const [available, setAvailable] = useState(false);
  const eligible = bookAssistantScope(file, true).reading;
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
  return bookAssistantScope(file, eligible && available);
}

function Paragraphs({ text }: { text: string }) {
  const styles = useStyles();
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph, index) => (
      <Text key={index} selectable={!Platform.isTV} style={styles.text}>
        {paragraph}
      </Text>
    ));
}

function Alternatives({ values }: { values: string[] | null | undefined }) {
  const palette = usePalette();
  const styles = useStyles();
  if (!values?.length) return null;
  return <Text style={[styles.text, { color: palette.muted }]}>{values.join(" · ")}</Text>;
}

function Sources({ answer }: { answer: AssistanceAnswer }) {
  const palette = usePalette();
  const styles = useStyles();
  if (Platform.isTV || !answer.sources?.length) return null;
  return answer.sources.map((source) => (
    <Text
      key={source.url}
      accessibilityRole="link"
      onPress={() => void Linking.openURL(source.url)}
      style={[styles.muted, { color: palette.accent }]}
    >
      {source.title}
    </Text>
  ));
}

function Answer({ result }: { result: AssistanceResult }) {
  const styles = useStyles();
  const palette = usePalette();
  if (result.state === "loading")
    return <ActivityIndicator accessibilityLabel="Thinking" size="large" />;
  if (result.state === "failed") return <Text style={styles.error}>{result.error}</Text>;
  const { answer } = result;
  if (result.task === "explain")
    return (
      <View style={{ gap: 8 }}>
        <Text style={styles.section}>
          {answer.term}
          {answer.kind && (
            <Text
              style={[styles.muted, { color: palette.muted }]}
            >{`  ${kinds[answer.kind]}`}</Text>
          )}
        </Text>
        {answer.meaning && <Paragraphs text={answer.meaning} />}
        {answer.context && (
          <Text style={[styles.text, { color: palette.muted }]}>{answer.context}</Text>
        )}
        <Alternatives values={answer.alternatives} />
        <Sources answer={answer} />
      </View>
    );
  if (result.task === "translate")
    return (
      <View style={{ gap: 8 }}>
        <Text selectable={!Platform.isTV} style={styles.section}>
          {answer.translation}
        </Text>
        <Alternatives values={answer.alternatives} />
        {answer.note && <Text style={[styles.text, { color: palette.muted }]}>{answer.note}</Text>}
      </View>
    );
  return (
    <View style={{ gap: 10 }}>
      <Paragraphs text={answer.text ?? ""} />
      <Sources answer={answer} />
    </View>
  );
}

export function ReaderAssistant({
  api,
  book,
  file,
  selection,
  initial,
  page,
  fraction,
  reading,
  close,
}: {
  api: Api;
  book: Book;
  file: BookFile;
  selection: ReaderPassage | null;
  initial: "explain" | "translate" | null;
  page: ReaderPassage | null;
  fraction: number;
  reading: boolean;
  close: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [language, setLanguage] = useState(translation);
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<AssistanceResult | null>(null);
  const generation = useRef(0);
  const target = selection ?? page;
  const busy = result?.state === "loading";
  const ask = (task: AssistanceTask, extra: Partial<AssistanceQuestion>) => {
    const current = ++generation.current;
    setResult({ task, state: "loading" });
    void askBookAssistant(
      api,
      book.id,
      file.id,
      { task, language: locale, ...extra },
      () => current === generation.current,
    ).then((answered) => answered && setResult(answered));
  };
  const askAbout = (task: "explain" | "translate", to = language) => {
    if (!target) return;
    ask(task, {
      language: task === "translate" ? to : locale,
      text: target.text.slice(0, 3000),
      context: target.context.slice(0, 3000),
    });
  };
  useEffect(() => {
    if (initial) askAbout(initial);
    return () => {
      generation.current += 1;
    };
  }, []);
  const askQuestion = () => {
    const trimmed = question.trim();
    if (trimmed) ask("question", { question: trimmed, fraction });
  };
  const quote = selection?.text ?? "";
  return (
    <ThemedModal title="AI" close={close}>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 12 }}>
        {selection && (
          <Text
            numberOfLines={4}
            style={[
              styles.text,
              {
                color: palette.muted,
                fontStyle: "italic",
                borderLeftWidth: 3,
                borderLeftColor: palette.accentBorder,
                paddingLeft: 12,
              },
            ]}
          >
            {quote}
          </Text>
        )}
        {target && (
          <View style={[styles.row, { flexWrap: "wrap" }]}>
            <Button
              title={selection ? "Explain" : "Explain page"}
              selected={result?.task === "explain"}
              preferredFocus={!initial}
              disabled={busy}
              action={() => askAbout("explain")}
            />
            <Button
              title={selection ? "Translate" : "Translate page"}
              selected={result?.task === "translate"}
              disabled={busy}
              action={() => askAbout("translate")}
            />
            <Choice
              label="Language"
              value={language}
              options={languageOptions}
              disabled={busy}
              change={(next) => {
                translation = next;
                setLanguage(next);
                if (result?.task === "translate") askAbout("translate", next);
              }}
            />
          </View>
        )}
        {reading && !selection && (
          <>
            <View style={[styles.row, { flexWrap: "wrap" }]}>
              <Button
                title="Story so far"
                disabled={busy}
                action={() => ask("recap", { fraction })}
              />
              <Button
                title="This chapter"
                disabled={busy}
                action={() => ask("chapter", { fraction })}
              />
            </View>
            <Field
              label="Ask about the book"
              value={question}
              onChangeText={setQuestion}
              maxLength={500}
              returnKeyType="send"
              onSubmitEditing={() => !busy && askQuestion()}
            />
            <Button title="Ask" disabled={busy || !question.trim()} action={askQuestion} />
          </>
        )}
        {result && <Answer result={result} />}
      </ScrollView>
    </ThemedModal>
  );
}
