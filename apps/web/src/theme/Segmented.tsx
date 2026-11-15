export function Segmented<Value extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Value;
  options: readonly (readonly [string, Value])[];
  onChange: (value: Value) => void;
}) {
  const custom = !options.some(([, option]) => option === value);
  return (
    <div className="appearance-field">
      <span className="appearance-label">{label}</span>
      <div className="segmented" role="group" aria-label={label}>
        {options.map(([name, option]) => (
          <button
            key={String(option)}
            type="button"
            aria-pressed={option === value}
            onClick={() => onChange(option)}
          >
            {name}
          </button>
        ))}
        {custom && (
          <button type="button" aria-pressed disabled>
            Custom
          </button>
        )}
      </div>
    </div>
  );
}
