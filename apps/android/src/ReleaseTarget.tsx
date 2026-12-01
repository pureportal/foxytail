import { Text } from "./ThemedText";
import { useState, type ReactNode } from "react";
import { ScrollView } from "react-native";
import type { Library, ReleaseCandidate } from "@foxytail/contracts";
import { releaseProblems, releaseReasonText } from "@foxytail/features";
import { Button, Check, useStyles } from "./controls";
import { usePalette } from "./palette";
import { useBack } from "./useBack";

export function ReleaseTarget({
  release,
  kind,
  libraries,
  busy,
  progress,
  submit,
  close,
}: {
  release: ReleaseCandidate;
  kind: string;
  libraries: Library[];
  busy: boolean;
  progress: ReactNode;
  submit: () => void;
  close: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const rejected = !release.assessment.eligible;
  useBack(close);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <ScrollView contentContainerStyle={styles.form}>
      <Button preferredFocus icon="back" title="Back to releases" action={close} />
      <Text accessibilityRole="header" style={styles.heading}>
        {release.release.title}
      </Text>
      {rejected && (
        <Text style={[styles.text, { color: palette.danger }]}>
          {releaseProblems(release).map(releaseReasonText).join(" · ")}
        </Text>
      )}
      {progress}
      <Check
        label="Confirm release identity"
        value={confirmed}
        change={setConfirmed}
        disabled={busy}
      />
      <Button
        title={rejected ? "Download anyway" : "Download release"}
        disabled={busy || !confirmed || !libraries.length}
        action={submit}
      />
      {!libraries.length && (
        <Text style={styles.text}>Add a managed {kind} library in Settings.</Text>
      )}
    </ScrollView>
  );
}
