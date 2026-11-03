import type { PlayerPreferences } from "./playerPreferences";

function Field<Value extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Value;
  options: readonly (readonly [Value, string])[];
  onChange: (value: Value) => void;
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(event) =>
          onChange(
            (typeof value === "number" ? Number(event.target.value) : event.target.value) as Value,
          )
        }
      >
        {options.map(([option, name]) => (
          <option key={option} value={option}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SubtitleAppearance({
  preferences,
  onChange,
}: {
  preferences: PlayerPreferences;
  onChange: (preferences: PlayerPreferences) => void;
}) {
  return (
    <div className="player-fields">
      <Field
        label="Size"
        value={preferences.subtitleSize}
        options={[
          [75, "75%"],
          [100, "100%"],
          [125, "125%"],
          [150, "150%"],
          [200, "200%"],
        ]}
        onChange={(subtitleSize) => onChange({ ...preferences, subtitleSize })}
      />
      <Field
        label="Position"
        value={preferences.subtitlePosition}
        options={[
          ["bottom", "Bottom"],
          ["middle", "Middle"],
          ["top", "Top"],
        ]}
        onChange={(subtitlePosition) => onChange({ ...preferences, subtitlePosition })}
      />
      <Field
        label="Style"
        value={preferences.subtitleStyle}
        options={[
          ["outline", "Outline"],
          ["shadow", "Shadow"],
          ["box", "Background"],
        ]}
        onChange={(subtitleStyle) => onChange({ ...preferences, subtitleStyle })}
      />
      <Field
        label="Color"
        value={preferences.subtitleColor}
        options={[
          ["white", "White"],
          ["yellow", "Yellow"],
          ["cyan", "Cyan"],
          ["green", "Green"],
        ]}
        onChange={(subtitleColor) => onChange({ ...preferences, subtitleColor })}
      />
      <Field
        label="Font"
        value={preferences.subtitleFont}
        options={[
          ["sans-serif", "Sans serif"],
          ["serif", "Serif"],
          ["monospace", "Monospace"],
        ]}
        onChange={(subtitleFont) => onChange({ ...preferences, subtitleFont })}
      />
    </div>
  );
}
