import { useId } from "react";
import "./setting-row.css";

export function SelectRow<Value extends string | number>({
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
  const id = useId();
  return (
    <div className="setting-row">
      <div className="setting-row-text">
        <label htmlFor={id}>{label}</label>
      </div>
      <div className="setting-row-control">
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(options[event.target.selectedIndex]![0])}
        >
          {options.map(([option, name]) => (
            <option key={option} value={option}>
              {name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
