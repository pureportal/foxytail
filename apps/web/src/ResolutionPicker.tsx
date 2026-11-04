import { useId } from "react";
import { resolutionLabel } from "@foxytail/features";
import "./resolution-picker.css";

export function ResolutionPicker({
  resolutions,
  value,
  disabled,
  onChange,
}: {
  resolutions: readonly number[];
  value: number;
  disabled: boolean;
  onChange: (resolution: number) => void;
}) {
  const name = useId();
  return (
    <div className="resolution-picker" role="radiogroup" aria-label="Resolution">
      {resolutions.map((resolution) => (
        <label key={resolution}>
          <input
            type="radio"
            name={name}
            checked={value === resolution}
            disabled={disabled}
            onChange={() => onChange(resolution)}
          />
          <span>{resolutionLabel(resolution)}</span>
        </label>
      ))}
    </div>
  );
}
