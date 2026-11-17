import { useState } from "react";
import { ScrollView } from "react-native";
import type { ArtworkKind, ArtworkRef } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { message } from "@foxytail/features";
import { Button, listEndPadding, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";
import { ArtworkPanel } from "./artwork/ArtworkPanel";

type ArtworkTarget = {
  api: Api;
  kind: ArtworkKind;
  id: string;
  title: string;
  run: (work: () => Promise<void>) => Promise<void>;
  onChange: (artwork: ArtworkRef | null) => Promise<void>;
};

export function ArtworkEditor(target: ArtworkTarget) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button title="Artwork" action={() => setOpen(true)} />
      {open && <ArtworkDialog {...target} close={() => setOpen(false)} />}
    </>
  );
}

export function ArtworkDialog({
  api,
  kind,
  id,
  title,
  run: report,
  onChange,
  close,
}: ArtworkTarget & { close: () => void }) {
  const styles = useStyles();
  const [error, setError] = useState("");
  const run = (work: () => Promise<void>) =>
    report(async () => {
      setError("");
      try {
        await work();
      } catch (error) {
        setError(message(error));
      }
    });
  return (
    <ThemedModal title="Artwork" size="full" close={close}>
      {!!error && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: listEndPadding }}
        keyboardShouldPersistTaps="handled"
      >
        <ArtworkPanel
          api={api}
          kind={kind}
          id={id}
          title={title}
          square={kind === "artist" || kind === "release"}
          run={run}
          onChange={onChange}
        />
      </ScrollView>
    </ThemedModal>
  );
}
