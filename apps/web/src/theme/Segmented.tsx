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
    <div className="appearance-field" role="group" aria-label={label}>
      <span className="appearance-label">
        {label}
        {custom && (
          <button type="button" className="appearance-custom" aria-pressed disabled>
            Custom
          </button>
        )}
      </span>
      <div className="segmented">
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
      </div>
    </div>
  );
}
