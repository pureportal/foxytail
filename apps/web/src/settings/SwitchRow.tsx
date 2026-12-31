import { useId, type ReactNode } from "react";
import "./setting-row.css";

export function SwitchRow({
  label,
  name,
  detail,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  name?: string;
  detail?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="setting-row">
      <div className="setting-row-text">
        <label htmlFor={id}>{label}</label>
        {detail && <span id={`${id}-detail`}>{detail}</span>}
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        name={name}
        checked={checked}
        disabled={disabled}
        aria-describedby={detail ? `${id}-detail` : undefined}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  );
}
