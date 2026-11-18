import { useEffect, useState } from "react";

export function NumberInput({
  label,
  value,
  minimum,
  maximum,
  unit,
  change,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  unit?: string;
  change: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (!Number.isFinite(parsed)) return setDraft(String(value));
    const next = Math.min(maximum, Math.max(minimum, parsed));
    setDraft(String(next));
    if (next !== value) change(next);
  };
  return (
    <label className="ambient-number">
      {label}
      <span>
        <input
          type="number"
          inputMode="numeric"
          min={minimum}
          max={maximum}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
        {unit && <span className="muted">{unit}</span>}
      </span>
    </label>
  );
}
