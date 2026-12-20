import { useEffect, useMemo, useRef, useState } from "react";
import { get_scan_schedule, update_scan_schedule, type Api } from "@foxytail/sdk";
import type { Library, ScanSchedule } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Modal } from "./Modal";

export function LibraryScanSchedule({
  api,
  library,
  onClose,
}: {
  api: Api;
  library: Library;
  onClose: () => void;
}) {
  const client = useMemo(() => api.sessionClient(), [api]);
  const [schedule, setSchedule] = useState<ScanSchedule | null>(null);
  const [minutes, setMinutes] = useState("1440");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const generation = useRef(0);
  const id = library.id;
  useEffect(() => {
    const current = ++generation.current;
    setSchedule(null);
    setError("");
    void (async () => {
      try {
        const value = await get_scan_schedule(client, { id });
        if (current !== generation.current) return;
        setSchedule(value);
        setMinutes(String(value.intervalSeconds / 60));
      } catch (error) {
        if (current === generation.current) setError(message(error));
      }
    })();
    return () => {
      generation.current++;
    };
  }, [client, id]);
  return (
    <Modal
      title="Scan schedule"
      closeLabel="Close scan schedule"
      onClose={onClose}
      busy={busy}
      dirty={schedule !== null && Number(minutes) * 60 !== schedule.intervalSeconds}
    >
      <p className="muted">{library.name}</p>
      {error && <p role="alert">{error}</p>}
      <form
        aria-label="Scan schedule"
        onChange={() => setSaved(false)}
        onSubmit={(event) => {
          event.preventDefault();
          if (!schedule || busy) return;
          const current = generation.current;
          setBusy(true);
          setError("");
          setSaved(false);
          void (async () => {
            try {
              const value = await update_scan_schedule(
                client,
                { id },
                { revision: schedule.revision, intervalSeconds: Number(minutes) * 60 },
              );
              if (current === generation.current) {
                setSchedule(value);
                setSaved(true);
              }
            } catch (error) {
              if (current === generation.current) setError(message(error));
            } finally {
              if (current === generation.current) setBusy(false);
            }
          })();
        }}
      >
        <label>
          Interval (minutes)
          <input
            type="number"
            min={5}
            max={43200}
            step={1}
            required
            value={minutes}
            disabled={!schedule || busy}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </label>
        <button className="primary" disabled={!schedule || busy}>
          {busy ? "Saving…" : "Save scan schedule"}
        </button>
        {saved && <p role="status">Scan schedule saved.</p>}
        {schedule && (
          <time dateTime={schedule.nextScanAt}>
            Next scan: {new Date(schedule.nextScanAt).toLocaleString()}
          </time>
        )}
      </form>
    </Modal>
  );
}
