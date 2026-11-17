import { Text } from "./ThemedText";
import { useState, type ReactNode } from "react";
import { ScrollView } from "react-native";
import type { Library, ReleaseCandidate } from "@foxytail/contracts";
import { Button, Check, useStyles } from "./controls";
import { useBack } from "./useBack";

export function ReleaseTarget({
  release,
  libraries,
  busy,
  progress,
  submit,
  close,
}: {
  release: ReleaseCandidate;
  libraries: Library[];
  busy: boolean;
  progress: ReactNode;
  submit: () => void;
  close: () => void;
}) {
  const styles = useStyles();
  useBack(close);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <ScrollView contentContainerStyle={styles.form}>
      <Button preferredFocus icon="back" title="Back to releases" action={close} />
      <Text accessibilityRole="header" style={styles.heading}>
        {release.release.title}
      </Text>
      {progress}
      <Check
        label="Confirm release identity"
        value={confirmed}
        change={setConfirmed}
        disabled={busy}
      />
      <Button
        title="Download release"
        disabled={busy || !confirmed || !libraries.length}
        action={submit}
      />
    </ScrollView>
  );
}
