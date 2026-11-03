import { useEffect, useMemo, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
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
  const [enabled, setEnabled] = useState(false);
  const [minutes, setMinutes] = useState("1440");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const generation = useRef(0);
  const route = `/api/v1/libraries/${encodeURIComponent(library.id)}/scan-schedule`;
  useEffect(() => {
    const current = ++generation.current;
    setSchedule(null);
    setError("");
    void (async () => {
      try {
        const value = await client.request<ScanSchedule>(route);
        if (current !== generation.current) return;
        setSchedule(value);
        setEnabled(value.interval_seconds !== null);
        setMinutes(String((value.interval_seconds ?? 86400) / 60));
      } catch (error) {
        if (current === generation.current) setError(message(error));
      }
    })();
    return () => {
      generation.current++;
    };
  }, [client, route]);
  return (
    <Modal
      title="Scan schedule"
      closeLabel="Close scan schedule"
      onClose={onClose}
      busy={busy}
      dirty={
        schedule !== null && (enabled ? Number(minutes) * 60 : null) !== schedule.interval_seconds
      }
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
              const value = await client.request<ScanSchedule>(route, "PUT", {
                revision: schedule.revision,
                interval_seconds: enabled ? Number(minutes) * 60 : null,
              });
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
          Automatic scans
          <input
            type="checkbox"
            checked={enabled}
            disabled={!schedule || busy}
            onChange={(event) => setEnabled(event.target.checked)}
          />
        </label>
        {enabled && (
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
        )}
        <button className="primary" disabled={!schedule || busy}>
          {busy ? "Saving…" : "Save scan schedule"}
        </button>
        {saved && <p role="status">Scan schedule saved.</p>}
        {schedule?.next_scan_at && (
          <time dateTime={schedule.next_scan_at}>
            Next scan: {new Date(schedule.next_scan_at).toLocaleString()}
          </time>
        )}
      </form>
    </Modal>
  );
}
