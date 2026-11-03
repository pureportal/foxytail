import { useSyncExternalStore } from "react";
import { SleepTimer, sleepMinutes, sleepTime } from "@foxytail/features";

export function SleepTimerField({ model }: { model: SleepTimer }) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  return (
    <div className="row sleep-timer">
      <label>
        Sleep timer
        <select
          value={state.minutes}
          onChange={(event) => model.setMinutes(Number(event.target.value))}
        >
          <option value="0">Off</option>
          {sleepMinutes.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes} {minutes === 1 ? "minute" : "minutes"}
            </option>
          ))}
        </select>
      </label>
      {state.minutes > 0 && (
        <output aria-label="Time until pause">{sleepTime(state.remaining_ms)}</output>
      )}
    </div>
  );
}
