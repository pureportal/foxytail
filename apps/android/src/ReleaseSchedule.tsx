import { Text } from "./ThemedText";
import { useEffect, useSyncExternalStore } from "react";
import { AppState, ScrollView } from "react-native";
import type { Integration, Library } from "@foxytail/contracts";
import { message, type AcquisitionSchedule } from "@foxytail/features";
import { ApiError } from "@foxytail/sdk";
import { Button, Check, Field, useStyles } from "./controls";
import { Choice } from "./Choice";
import { useBack } from "./useBack";

export function ReleaseSchedule({
  model,
  downloaders,
  libraries,
  run,
  close,
  updated,
}: {
  model: AcquisitionSchedule;
  updated: () => Promise<void>;
  downloaders: Integration[];
  libraries: Library[];
  run: (work: () => Promise<void>) => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  useEffect(() => {
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void run(() => model.refreshStatus());
    }, 5000);
    return () => clearInterval(timer);
  }, [model, run]);
  const value = state.draft;
  const busy = state.loading || state.saving;
  useBack(() => {
    if (!busy) close();
  });
  return (
    <ScrollView contentContainerStyle={styles.form}>
      <Text accessibilityRole="header" style={styles.heading}>
        Search schedule
      </Text>
      <Button title="Back to releases" disabled={busy} action={close} />
      <Check
        label="Repeat search"
        value={value.repeat}
        change={(repeat) => model.edit({ repeat })}
        disabled={busy}
      />
      {value.repeat && (
        <>
          <Field
            label="Interval (minutes)"
            value={value.interval}
            onChangeText={(interval) => model.edit({ interval })}
            keyboardType="number-pad"
            maxLength={4}
            editable={!busy}
          />
          <Field
            label="Start (ISO 8601)"
            value={value.start}
            onChangeText={(start) => model.edit({ start })}
            maxLength={40}
            editable={!busy}
          />
          <Check
            label="Download matching releases automatically"
            value={value.automatic}
            change={(automatic) => model.edit({ automatic })}
            disabled={busy || !downloaders.length || !libraries.length}
          />
          {(!downloaders.length || !libraries.length) && (
            <Text style={styles.text}>
              Configure a downloader and a managed import library first.
            </Text>
          )}
          {value.automatic && (
            <>
              <Choice
                label="Automatic downloader"
                value={value.downloader}
                options={downloaders.map((item) => ({ id: item.id, label: item.name }))}
                change={(downloader) => model.edit({ downloader })}
                disabled={busy}
              />
              <Choice
                label="Automatic import library"
                value={value.library}
                options={libraries.map((item) => ({ id: item.id, label: item.name }))}
                change={(library) => model.edit({ library })}
                disabled={busy}
              />
              <Field
                label="SABnzbd category"
                value={value.category}
                onChangeText={(category) => model.edit({ category })}
                maxLength={128}
                editable={!busy}
              />
            </>
          )}
        </>
      )}
      {state.conflict && (
        <>
          <Button
            title="Use saved schedule"
            disabled={busy}
            action={() =>
              void run(async () => {
                await model.reload(false);
              })
            }
          />
          <Button
            title="Keep my changes"
            disabled={busy}
            action={() =>
              void run(async () => {
                await model.reload(true);
              })
            }
          />
        </>
      )}
      <Button
        title={state.saving ? "Saving schedule?" : "Save search schedule"}
        disabled={busy || !state.loaded || state.conflict || !value.indexer}
        action={() =>
          void run(async () => {
            if (await model.save()) {
              await updated();
              close();
            }
          })
        }
      />
      {state.monitor?.enabled && (
        <Text style={styles.text}>
          Next search: {new Date(state.monitor.next_search_at).toLocaleString()}
        </Text>
      )}
      {state.monitor?.last_error && (
        <Text style={styles.text}>{message(new ApiError(state.monitor.last_error, 502))}</Text>
      )}
    </ScrollView>
  );
}
