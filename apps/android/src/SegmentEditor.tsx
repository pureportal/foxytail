import { useEffect, useState } from "react";
import { ScrollView, ToastAndroid, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import {
  detectEpisodeSegments,
  loadEpisodeSegments,
  message,
  saveEpisodeSegments,
  segmentFieldLabels,
  type EpisodeSegments,
  type SegmentField,
  type SegmentTimes,
} from "@foxytail/features";
import { Button, Field, Loading, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

const fields = Object.entries(segmentFieldLabels) as [SegmentField, string][];

export function SegmentEditor({ api, item, close }: { api: Api; item: Item; close: () => void }) {
  const styles = useStyles();
  const [saved, setSaved] = useState<EpisodeSegments | null>(null);
  const [times, setTimes] = useState<SegmentTimes | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let current = true;
    loadEpisodeSegments(api, item.id).then(
      (loaded) => {
        if (!current) return;
        setSaved(loaded);
        setTimes(loaded.times);
      },
      (error) => current && setProblem(message(error)),
    );
    return () => {
      current = false;
    };
  }, [api, item.id]);
  const finish = (work: () => Promise<void>, done: string) => {
    setBusy(true);
    setProblem("");
    void work().then(
      () => {
        ToastAndroid.show(done, ToastAndroid.SHORT);
        close();
      },
      (error) => {
        setProblem(message(error));
        setBusy(false);
      },
    );
  };
  return (
    <ThemedModal title="Intro and credits" close={close}>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 12 }}>
        {!saved && problem === "" && <Loading />}
        {saved && times && (
          <>
            {fields.map(([field, label]) => (
              <Field
                key={field}
                label={label}
                value={times[field]}
                placeholder="00:00:00"
                autoComplete="off"
                autoCorrect={false}
                editable={!busy}
                onChangeText={(value) => setTimes({ ...times, [field]: value })}
              />
            ))}
            <View style={styles.row}>
              <Button
                primary
                title="Save"
                busy={busy}
                disabled={times === saved.times}
                action={() =>
                  finish(
                    () => saveEpisodeSegments(api, saved.fileId, times),
                    "Intro and credits saved",
                  )
                }
              />
              {saved.corrected && (
                <Button
                  title="Detect automatically"
                  disabled={busy}
                  action={() =>
                    finish(
                      () => detectEpisodeSegments(api, saved.fileId),
                      "Detecting intro and credits",
                    )
                  }
                />
              )}
            </View>
          </>
        )}
        {problem !== "" && (
          <Text accessibilityRole="alert" style={styles.error}>
            {problem}
          </Text>
        )}
      </ScrollView>
    </ThemedModal>
  );
}
