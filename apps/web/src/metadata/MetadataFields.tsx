import { useId, useState, type ReactNode } from "react";
import { addListValue, type MetadataField } from "@foxytail/features";
import { Icon } from "../Icon";

export function FieldFrame({
  id,
  label,
  locked,
  source,
  canReset,
  disabled,
  wide = false,
  onLock,
  onReset,
  children,
}: {
  id: string;
  label: string;
  locked: boolean;
  source: string | null;
  canReset: boolean;
  disabled: boolean;
  wide?: boolean;
  onLock: (locked: boolean) => void;
  onReset: () => void;
  children: ReactNode;
}) {
  return (
    <div className="metadata-field" data-wide={wide || undefined} data-locked={locked || undefined}>
      <div className="metadata-field-heading">
        <label htmlFor={id}>{label}</label>
        {source && <span className="metadata-field-source">{source}</span>}
        {canReset && (
          <button
            type="button"
            className="link-button"
            aria-label={`Use sources for ${label}`}
            disabled={disabled}
            onClick={onReset}
          >
            Reset
          </button>
        )}
        <label className="metadata-lock" title={locked ? "Locked" : "Lock"}>
          <input
            type="checkbox"
            aria-label={`Lock ${label.toLowerCase()}`}
            checked={locked}
            disabled={disabled}
            onChange={(event) => onLock(event.target.checked)}
          />
          <Icon name={locked ? "lock" : "unlock"} />
        </label>
      </div>
      {children}
    </div>
  );
}

function ListInput({
  id,
  label,
  values,
  limit,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  values: string[];
  limit: number;
  disabled: boolean;
  onChange: (values: string[]) => void;
}) {
  const [text, setText] = useState("");
  const commit = () => {
    onChange(addListValue(values, text, limit));
    setText("");
  };
  return (
    <div className="metadata-list">
      {values.length > 0 && (
        <ul aria-label={`Selected ${label.toLowerCase()}`}>
          {values.map((value) => (
            <li key={value}>
              {value}
              <button
                type="button"
                aria-label={`Remove ${value}`}
                disabled={disabled}
                onClick={() => onChange(values.filter((entry) => entry !== value))}
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id={id}
        value={text}
        disabled={disabled || values.length >= limit}
        maxLength={120}
        placeholder={values.length ? "" : "Add genre"}
        onChange={(event) => {
          const next = event.target.value;
          if (next.includes(",")) {
            let updated = values;
            for (const part of next.split(",")) updated = addListValue(updated, part, limit);
            onChange(updated);
            setText("");
          } else setText(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Backspace" && !text && values.length)
            onChange(values.slice(0, -1));
        }}
        onBlur={() => text.trim() && commit()}
      />
    </div>
  );
}

export function FieldControl({
  field,
  value,
  disabled,
  onChange,
  frame,
}: {
  field: MetadataField;
  value: string | string[];
  disabled: boolean;
  onChange: (value: string | string[]) => void;
  frame: (id: string, children: ReactNode) => ReactNode;
}) {
  const id = useId();
  if (field.input === "list")
    return frame(
      id,
      <ListInput
        id={id}
        label={field.label}
        values={Array.isArray(value) ? value : []}
        limit={field.max}
        disabled={disabled}
        onChange={onChange}
      />,
    );
  const text = Array.isArray(value) ? value.join(", ") : value;
  if (field.input === "textarea")
    return frame(
      id,
      <textarea
        id={id}
        value={text}
        maxLength={field.max}
        rows={6}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />,
    );
  return frame(
    id,
    <input
      id={id}
      value={text}
      type={field.input === "number" ? "number" : "text"}
      inputMode={field.input === "number" ? "numeric" : undefined}
      min={field.input === "number" ? 1 : undefined}
      max={field.input === "number" ? field.max : undefined}
      maxLength={field.input === "number" ? undefined : field.max}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />,
  );
}
