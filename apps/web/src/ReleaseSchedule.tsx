import type { AcquisitionSchedule } from "@foxytail/features";
import { message } from "@foxytail/features";
import type { Integration, Library } from "@foxytail/contracts";
import { ApiError } from "@foxytail/sdk";
import { useEffect, useState, useSyncExternalStore } from "react";
import { DestinationPicker } from "./DestinationPicker";

export function ReleaseSchedule({
  model,
  kind,
  downloaders,
  libraries,
  disabled,
  run,
  updated,
}: {
  model: AcquisitionSchedule;
  kind: string;
  updated: () => Promise<void>;
  downloaders: Integration[];
  libraries: Library[];
  disabled: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      if (!document.hidden) void run(() => model.refreshStatus());
    }, 5000);
    return () => clearInterval(timer);
  }, [open, model, run]);
  const value = state.draft;
  const working = disabled || state.loading || state.saving;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Search schedule</summary>
      <label>
        <input
          type="checkbox"
          checked={value.repeat}
          onChange={(event) => model.edit({ repeat: event.target.checked })}
          disabled={working}
        />
        Repeat search
      </label>
      {value.repeat && (
        <>
          <label>
            Interval (minutes)
            <input
              type="number"
              min={5}
              max={1440}
              value={value.interval}
              onChange={(event) => model.edit({ interval: event.target.value })}
              disabled={working}
              required
            />
          </label>
          <label>
            Start time
            <input
              type="datetime-local"
              value={
                value.start
                  ? new Date(
                      Date.parse(value.start) - new Date(value.start).getTimezoneOffset() * 60000,
                    )
                      .toISOString()
                      .slice(0, 16)
                  : ""
              }
              onChange={(event) =>
                model.edit({
                  start: event.target.value ? new Date(event.target.value).toISOString() : "",
                })
              }
              disabled={working}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.automatic}
              onChange={(event) => model.edit({ automatic: event.target.checked })}
              disabled={working || !downloaders.length || !libraries.length}
            />
            Download matching releases automatically
          </label>
          {(!downloaders.length || !libraries.length) && (
            <p>Configure a downloader and a managed import library first.</p>
          )}
          {value.automatic && (
            <>
              <label>
                Automatic downloader
                <select
                  required
                  value={value.downloader}
                  disabled={working}
                  onChange={(event) => model.edit({ downloader: event.target.value })}
                >
                  <option value="" disabled>
                    Select downloader
                  </option>
                  {downloaders.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <DestinationPicker
                label="Automatic import library"
                placeholder="Select library"
                libraries={libraries}
                kind={kind}
                library={value.library}
                folder={value.folder}
                disabled={working}
                onChange={(library, folder) => model.edit({ library, folder })}
              />
              <label>
                SABnzbd category
                <input
                  value={value.category}
                  maxLength={128}
                  disabled={working}
                  onChange={(event) => model.edit({ category: event.target.value })}
                />
              </label>
            </>
          )}
        </>
      )}
      {state.conflict && (
        <div>
          <button
            type="button"
            disabled={working}
            onClick={() =>
              void run(async () => {
                await model.reload(false);
              })
            }
          >
            Use saved schedule
          </button>
          <button
            type="button"
            disabled={working}
            onClick={() =>
              void run(async () => {
                await model.reload(true);
              })
            }
          >
            Keep my changes
          </button>
        </div>
      )}
      <button
        type="button"
        disabled={working || !state.loaded || state.conflict || !value.indexer}
        onClick={() =>
          void run(async () => {
            if (await model.save()) await updated();
          })
        }
      >
        {state.saving ? "Saving schedule…" : "Save search schedule"}
      </button>
      {state.monitor?.enabled && (
        <p>Next search: {new Date(state.monitor.next_search_at).toLocaleString()}</p>
      )}
      {state.monitor?.last_error && <p>{message(new ApiError(state.monitor.last_error, 502))}</p>}
    </details>
  );
}
