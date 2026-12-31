import type { AcquisitionSchedule } from "@foxytail/features";
import { message } from "@foxytail/features";
import type { Library } from "@foxytail/contracts";
import { ApiError } from "@foxytail/sdk";
import { useEffect, useState, useSyncExternalStore } from "react";
import { StableLabel } from "./StableLabel";

export function ReleaseSchedule({
  model,
  libraries,
  disabled,
  run,
  updated,
}: {
  model: AcquisitionSchedule;
  updated: () => Promise<void>;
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
              disabled={working || !libraries.length}
            />
            Download matching releases automatically
          </label>
          {!libraries.length && <p>Add a library first.</p>}
        </>
      )}
      {state.conflict ? (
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
      ) : (
        <button
          type="button"
          disabled={working || !state.loaded || !value.indexer}
          onClick={() =>
            void run(async () => {
              if (await model.save()) await updated();
            })
          }
        >
          <StableLabel
            value={state.saving ? "Saving schedule…" : "Save search schedule"}
            options={["Save search schedule", "Saving schedule…"]}
          />
        </button>
      )}
      <p className="reserved-line">
        {state.monitor?.enabled &&
          `Next search: ${new Date(state.monitor.nextSearchAt).toLocaleString()}`}
      </p>
      {state.monitor?.lastError && <p>{message(new ApiError(state.monitor.lastError, 502))}</p>}
    </details>
  );
}
