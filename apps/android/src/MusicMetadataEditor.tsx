import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Keyboard, Modal, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ArtworkRef, MusicEntityKind } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { MusicMetadata, musicMetadataFields, message } from "@foxytail/features";
import { Button, Field, useStyles } from "./controls";
import { ArtworkPanel } from "./artwork/ArtworkPanel";

export function MusicMetadataEditor({
  api,
  kind,
  id,
  close,
  onChange,
  onArtworkChange,
}: {
  api: Api;
  kind: MusicEntityKind;
  id: string;
  close: () => void;
  onChange: () => Promise<void>;
  onArtworkChange: (artwork: ArtworkRef | null) => Promise<void>;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const model = useMemo(() => new MusicMetadata(api, kind, id), [api, kind, id]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [error, setError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [focusedHistory, setFocusedHistory] = useState<number | null>(null);
  useEffect(() => {
    void model.load().catch((error) => setError(message(error)));
    return () => model.clear();
  }, [model]);
  const run = async (work: () => Promise<unknown>) => {
    Keyboard.dismiss();
    setError("");
    try {
      await work();
    } catch (error) {
      setError(message(error));
    }
  };
  const changed = async (work: () => ReturnType<MusicMetadata["save"]>) => {
    if (await work()) {
      setHistoryOpen(false);
      await onChange();
    }
  };
  const busy = state.loading || state.saving;
  return (
    <Modal
      visible
      animationType="none"
      onRequestClose={() => {
        if (!state.saving) close();
      }}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background, padding: 16 }}>
        <ScrollView
          contentContainerStyle={styles.form}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={false}
        >
          <Text accessibilityRole="header" style={styles.heading}>
            {kind === "artist" ? "Edit artist" : "Edit album"}
          </Text>
          <Button title="Close" disabled={state.saving} action={close} />
          {!!error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          {state.record ? (
            musicMetadataFields[kind].map(({ key, label }) => (
              <View key={key}>
                <Field
                  label={label}
                  value={state.draft[key] ?? ""}
                  editable={!busy}
                  maxLength={300}
                  keyboardType={key === "year" ? "number-pad" : "default"}
                  onChangeText={(value) => model.set(key, value)}
                />
                {!!model.fieldError(key) && (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {model.fieldError(key)}
                  </Text>
                )}
                {state.custom.includes(key) && (
                  <Button
                    title="Use source"
                    label={`Use source ${label.toLowerCase()}`}
                    disabled={busy}
                    action={() => model.reset(key)}
                  />
                )}
              </View>
            ))
          ) : state.loading ? (
            <Text style={styles.text}>Loading…</Text>
          ) : (
            <Button title="Retry" action={() => void run(() => model.load())} />
          )}
          {state.conflict && (
            <Button
              title="Discard edits and reload"
              disabled={busy}
              action={() => void run(() => model.load())}
            />
          )}
          <Button
            title={state.saving ? "Saving…" : "Save"}
            disabled={!model.ready()}
            action={() => void run(() => changed(() => model.save()))}
          />
          <Button
            title="History"
            disabled={busy || !state.record}
            busy={state.historyLoading}
            action={() => {
              setHistoryOpen(!historyOpen);
              if (!historyOpen) void run(() => model.history());
            }}
          />
          {state.record && (
            <>
              <Text accessibilityRole="header" style={styles.section}>
                Artwork
              </Text>
              <ArtworkPanel
                api={api}
                kind={kind}
                id={id}
                title={state.draft[kind === "artist" ? "name" : "title"] ?? ""}
                square
                run={run}
                onChange={onArtworkChange}
              />
            </>
          )}
          {historyOpen && (
            <View>
              {state.historyLoading ? (
                <Text style={styles.text}>Loading…</Text>
              ) : state.history.length ? (
                state.history.map((entry) => (
                  <View
                    key={entry.id}
                    focusable={Platform.isTV}
                    accessibilityLabel={new Date(entry.changed_at).toLocaleString()}
                    onFocus={() => setFocusedHistory(entry.id)}
                    onBlur={() => setFocusedHistory(null)}
                    style={[
                      styles.item,
                      Platform.isTV && { borderWidth: 2, borderColor: "transparent" },
                      focusedHistory === entry.id && styles.focused,
                    ]}
                  >
                    <Text style={styles.text}>{new Date(entry.changed_at).toLocaleString()}</Text>
                    {musicMetadataFields[kind]
                      .filter(
                        ({ key }) => entry.previous.overrides[key] !== entry.next.overrides[key],
                      )
                      .map(({ key, label }) => (
                        <Text key={key} style={styles.text}>
                          {label}: {String(entry.previous.fields[key] ?? "—")} →{" "}
                          {String(entry.next.fields[key] ?? "—")}
                        </Text>
                      ))}
                    <Button
                      title="Undo edit"
                      label={`Undo edit ${entry.id}`}
                      disabled={busy || state.conflict || model.dirty()}
                      action={() => void run(() => changed(() => model.restore(entry.id)))}
                    />
                  </View>
                ))
              ) : (
                <Text style={styles.text}>No edits</Text>
              )}
              {!!state.historyCursor && (
                <Button
                  title="Older edits"
                  disabled={busy || state.historyLoading}
                  action={() => void run(() => model.history(true))}
                />
              )}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
