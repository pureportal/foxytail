import { useEffect, useState } from "react";
import { Icon } from "../../Icon";

export function NumberInput({
  label,
  value,
  minimum,
  maximum,
  step = 1,
  unit,
  change,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  step?: number;
  unit?: string;
  change: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const apply = (next: number) => {
    const bounded = Math.min(maximum, Math.max(minimum, next));
    setDraft(String(bounded));
    if (bounded !== value) change(bounded);
  };
  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    apply(Number.isFinite(parsed) ? parsed : value);
  };
  return (
    <div className="ambient-number" role="group" aria-label={label}>
      <span aria-hidden="true">{unit ? `${label} (${unit})` : label}</span>
      <div>
        <button
          type="button"
          className="icon-button"
          aria-label={`Less: ${label}`}
          disabled={value <= minimum}
          onClick={() => apply(value - step)}
        >
          <Icon name="minus" />
        </button>
        <input
          type="text"
          inputMode="numeric"
          aria-label={label}
          value={draft}
          onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            apply(value + (event.key === "ArrowUp" ? step : -step));
          }}
        />
        <button
          type="button"
          className="icon-button"
          aria-label={`More: ${label}`}
          disabled={value >= maximum}
          onClick={() => apply(value + step)}
        >
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}
