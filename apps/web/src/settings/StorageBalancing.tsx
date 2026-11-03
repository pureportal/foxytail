import { useState } from "react";
import type { BalanceSettings } from "@foxytail/contracts";
import {
  balanceDraft,
  balanceInput,
  balanceStrategies,
  weekdays,
  type BalanceDraft,
} from "@foxytail/features";
import { Advanced } from "./advanced";

const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function StorageBalancing({
  settings,
  busy,
  confirmed,
  onSave,
}: {
  settings: BalanceSettings;
  busy: boolean;
  confirmed: boolean;
  onSave: (settings: BalanceSettings) => Promise<void>;
}) {
  const saved = balanceDraft(settings, browserTimezone);
  const [draft, setDraft] = useState<BalanceDraft>(saved);
  const input = balanceInput(draft, settings.revision);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const change = (next: Partial<BalanceDraft>) => setDraft((current) => ({ ...current, ...next }));
  const percentage = draft.strategy === "percentage";
  return (
    <form
      className="storage-balance-form"
      aria-label="Balancing"
      aria-busy={busy}
      data-unsaved={dirty || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (!input || !dirty || busy) return;
        void onSave(input);
      }}
    >
      <label className="library-toggle">
        <input
          type="checkbox"
          checked={draft.enabled}
          disabled={busy}
          onChange={(event) => change({ enabled: event.target.checked })}
        />
        Automatic balancing
      </label>
      <fieldset className="storage-choice">
        <legend>Goal</legend>
        {balanceStrategies.map(([strategy, label]) => (
          <label key={strategy}>
            <input
              type="radio"
              name="strategy"
              checked={draft.strategy === strategy}
              disabled={busy}
              onChange={() => change({ strategy })}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <Advanced>
        <div className="row">
          {percentage ? (
            <label>
              Allowed difference (%)
              <input
                type="number"
                min={1}
                max={50}
                step={1}
                required
                value={draft.tolerancePercent}
                disabled={busy}
                onChange={(event) => change({ tolerancePercent: event.target.value })}
              />
            </label>
          ) : (
            <label>
              Allowed difference (GiB)
              <input
                type="number"
                min={1}
                max={100000}
                step={1}
                required
                value={draft.toleranceGib}
                disabled={busy}
                onChange={(event) => change({ toleranceGib: event.target.value })}
              />
            </label>
          )}
          <label>
            Limit per run (GiB)
            <input
              type="number"
              min={1}
              max={1000000}
              step={1}
              placeholder="No limit"
              value={draft.limitGib}
              disabled={busy}
              onChange={(event) => change({ limitGib: event.target.value })}
            />
          </label>
        </div>
      </Advanced>
      {draft.enabled && (
        <>
          <fieldset className="storage-days">
            <legend>Days</legend>
            <div>
              {weekdays.map(([day, label]) => (
                <label key={day} className="storage-day">
                  <input
                    type="checkbox"
                    checked={draft.days.includes(day)}
                    disabled={busy}
                    onChange={(event) =>
                      change({
                        days: event.target.checked
                          ? [...draft.days, day]
                          : draft.days.filter((entry) => entry !== day),
                      })
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="row">
            <label>
              {draft.timezone === browserTimezone ? "Start" : `Start (${draft.timezone})`}
              <input
                type="time"
                step={60}
                required
                value={draft.start}
                disabled={busy}
                onChange={(event) => change({ start: event.target.value })}
              />
            </label>
            <label>
              Duration (hours)
              <input
                type="number"
                min={0.25}
                max={24}
                step={0.25}
                required
                value={draft.hours}
                disabled={busy}
                onChange={(event) => change({ hours: event.target.value })}
              />
            </label>
          </div>
        </>
      )}
      <div className="row">
        <button className="primary" disabled={!dirty || !input || busy}>
          Save balancing
        </button>
        {dirty && (
          <button type="button" disabled={busy} onClick={() => setDraft(saved)}>
            Discard changes
          </button>
        )}
        {confirmed && !dirty && <span role="status">Saved</span>}
      </div>
    </form>
  );
}
