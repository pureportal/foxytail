import { useEffect, useState } from "react";
import { library_scan_schedule, library_scan_schedule_update, type Api } from "@foxytail/sdk";
import type { Library, ScanSchedule } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Button, Field, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { Dialog } from "./Dialog";
import { useAction } from "./actions";

function validMinutes(value: string) {
  const minutes = Number(value);
  return value.trim() !== "" && Number.isInteger(minutes) && minutes >= 5 && minutes <= 43200;
}

export function LibraryScanSchedule({
  api,
  library,
  close,
}: {
  api: Api;
  library: Library;
  close: () => void;
}) {
  const styles = useStyles();
  const { busy, error, act } = useAction();
  const [schedule, setSchedule] = useState<ScanSchedule | null>(null);
  const [loadError, setLoadError] = useState("");
  const [minutes, setMinutes] = useState("1440");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let active = true;
    library_scan_schedule(api, { id: library.id }).then(
      (value) => {
        if (!active) return;
        setSchedule(value);
        setMinutes(String(value.interval_seconds / 60));
      },
      (failure) => active && setLoadError(message(failure)),
    );
    return () => {
      active = false;
    };
  }, [api, library.id]);
  const dirty = schedule !== null && Number(minutes) * 60 !== schedule.interval_seconds;
  return (
    <Dialog
      title="Scan schedule"
      close={close}
      busy={busy}
      dirty={dirty}
      error={loadError || error}
    >
      <Text style={styles.muted}>{library.name}</Text>
      <Field
        label="Interval (minutes)"
        value={minutes}
        onChangeText={(value) => {
          setMinutes(value);
          setSaved(false);
        }}
        keyboardType="number-pad"
        maxLength={5}
        editable={schedule !== null && !busy}
      />
      <Button
        title={busy ? "Saving…" : "Save scan schedule"}
        primary
        busy={busy}
        disabled={!schedule || !validMinutes(minutes)}
        action={() =>
          void act(async () => {
            if (!schedule) return;
            setSaved(false);
            const value = await library_scan_schedule_update(
              api,
              { id: library.id },
              { revision: schedule.revision, interval_seconds: Number(minutes) * 60 },
            );
            setSchedule(value);
            setSaved(true);
          })
        }
      />
      {saved && (
        <Text accessibilityRole="alert" style={styles.text}>
          Scan schedule saved.
        </Text>
      )}
      {schedule && (
        <Text style={styles.muted}>
          {`Next scan: ${new Date(schedule.next_scan_at).toLocaleString()}`}
        </Text>
      )}
    </Dialog>
  );
}
