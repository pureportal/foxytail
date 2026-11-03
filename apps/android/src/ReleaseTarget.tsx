import { Text } from "./ThemedText";
import { useState, type ReactNode } from "react";
import { ScrollView } from "react-native";
import type { ReleaseSubmission } from "@foxytail/features";
import type { Integration, Library, ReleaseCandidate } from "@foxytail/contracts";
import { Button, Check, Field, useStyles } from "./controls";
import { Choice } from "./Choice";
import { useBack } from "./useBack";

export function ReleaseTarget({
  release,
  downloaders,
  libraries,
  busy,
  progress,
  submit,
  close,
}: {
  release: ReleaseCandidate;
  downloaders: Integration[];
  libraries: Library[];
  busy: boolean;
  progress: ReactNode;
  submit: (target: Parameters<ReleaseSubmission["submit"]>[1]) => void;
  close: () => void;
}) {
  const styles = useStyles();
  useBack(close);
  const [downloader, setDownloader] = useState(downloaders[0]?.id ?? "");
  const [library, setLibrary] = useState(libraries[0]?.id ?? "");
  const [category, setCategory] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  return (
    <ScrollView contentContainerStyle={styles.form}>
      <Button title="Back to releases" action={close} />
      <Text accessibilityRole="header" style={styles.heading}>
        {release.release.title}
      </Text>
      {progress}
      <Choice
        label="Download service"
        value={downloader}
        options={downloaders.map((service) => ({ id: service.id, label: service.name }))}
        disabled={busy}
        change={(id) => {
          setDownloader(id);
          setConfirmed(false);
        }}
      />
      <Choice
        label="Import library"
        value={library}
        options={libraries.map((library) => ({ id: library.id, label: library.name }))}
        disabled={busy}
        change={(id) => {
          setLibrary(id);
          setConfirmed(false);
        }}
      />
      <Field
        label="Category"
        value={category}
        onChangeText={setCategory}
        editable={!busy}
        maxLength={128}
      />
      <Check
        label="Confirm release identity"
        value={confirmed}
        change={setConfirmed}
        disabled={busy}
      />
      <Button
        title="Download release"
        disabled={busy || !confirmed || !downloader || !library}
        action={() => submit({ downloader_id: downloader, library_id: library, category })}
      />
    </ScrollView>
  );
}
