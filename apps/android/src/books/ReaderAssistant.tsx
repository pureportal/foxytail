import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, ScrollView, TextInput, View } from "react-native";
import { serverCapabilities, type Api } from "@foxytail/sdk";
import type { Book, BookFile } from "@foxytail/contracts";
import {
  askBookAssistant,
  bookAssistantScope,
  preferredTranslationLanguage,
  textFraction,
  translationLanguages,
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

export function useReaderAssistant(api: Api, book: Book, file: BookFile) {
  const [available, setAvailable] = useState(false);
  const eligible = bookAssistantScope(book, file, true).reading;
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
  return eligible && available;
}

function Answer({ result }: { result: AssistanceResult }) {
  const styles = useStyles();
  if (result.state === "loading")
    return <ActivityIndicator accessibilityLabel="Thinking" size="large" />;
  if (result.state === "failed") return <Text style={styles.error}>{result.error}</Text>;
  return (
    <View style={{ gap: 10 }}>
      {(result.answer.text ?? "")
        .split(/\n\s*\n/)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean)
        .map((paragraph, index) => (
          <Text key={index} selectable={!Platform.isTV} style={styles.text}>
            {paragraph}
          </Text>
        ))}
    </View>
  );
}

export function ReaderAssistant({
  api,
  book,
  file,
  blocks,
  start,
  close,
}: {
  api: Api;
  book: Book;
  file: BookFile;
  blocks: { text: string }[];
  start: number;
  close: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [index, setIndex] = useState(Math.min(Math.max(0, start), blocks.length - 1));
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [language, setLanguage] = useState(translation);
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<AssistanceResult | null>(null);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );
  const fraction = textFraction(blocks, start);
  const passage = blocks[index]?.text ?? "";
  const selected = passage.slice(selection.start, selection.end).trim();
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
  const askAboutPassage = (task: "explain" | "translate", target = language) =>
    ask(task, {
      language: task === "translate" ? target : locale,
      text: (selected || passage).slice(0, 3000),
      context: passage.slice(0, 3000),
    });
  const askQuestion = () => {
    const trimmed = question.trim();
    if (trimmed) ask("question", { question: trimmed, fraction });
  };
  const move = (delta: number) => {
    setIndex((value) => Math.min(blocks.length - 1, Math.max(0, value + delta)));
    setSelection({ start: 0, end: 0 });
  };
  return (
    <ThemedModal title="AI" close={close}>
      <ScrollView contentContainerStyle={{ gap: 12 }}>
        {Platform.isTV ? (
          <Text style={[styles.text, { color: palette.muted }]}>{passage}</Text>
        ) : (
          <TextInput
            accessibilityLabel="Passage"
            value={passage}
            multiline
            scrollEnabled={false}
            showSoftInputOnFocus={false}
            onSelectionChange={(event) => setSelection(event.nativeEvent.selection)}
            style={[
              styles.text,
              {
                color: palette.muted,
                backgroundColor: "transparent",
                padding: 0,
                textAlignVertical: "top",
              },
            ]}
          />
        )}
        <View style={[styles.row, { gap: 8 }]}>
          <Button
            title="Previous"
            label="Previous paragraph"
            disabled={busy || index === 0}
            action={() => move(-1)}
          />
          <Button
            title="Next"
            label="Next paragraph"
            disabled={busy || index >= blocks.length - 1}
            action={() => move(1)}
          />
        </View>
        <View style={[styles.row, { gap: 8 }]}>
          <Button
            title="Explain"
            primary
            preferredFocus
            disabled={busy || !passage}
            action={() => askAboutPassage("explain")}
          />
          <Button
            title="Translate"
            disabled={busy || !passage}
            action={() => askAboutPassage("translate")}
          />
          <Choice
            label="Language"
            value={language}
            options={languageOptions}
            disabled={busy}
            change={(next) => {
              translation = next;
              setLanguage(next);
              if (result?.task === "translate") askAboutPassage("translate", next);
            }}
          />
        </View>
        <View style={[styles.row, { gap: 8 }]}>
          <Button title="Story so far" disabled={busy} action={() => ask("recap", { fraction })} />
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
        {result && <Answer result={result} />}
      </ScrollView>
    </ThemedModal>
  );
}
