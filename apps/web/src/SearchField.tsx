import { useRef } from "react";
import { Icon } from "./Icon";
import "./search-field.css";

export function SearchField({
  label,
  placeholder = label,
  value,
  onChange,
  onClear,
  clearable = Boolean(value),
  disabled = false,
  shortcut,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  clearable?: boolean;
  disabled?: boolean;
  shortcut?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="search-field">
      <Icon name="search" />
      <input
        ref={input}
        type="search"
        aria-label={label}
        aria-keyshortcuts={shortcut}
        placeholder={placeholder}
        value={value}
        maxLength={200}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {clearable && (
        <button
          type="button"
          className="search-clear"
          aria-label="Clear search"
          disabled={disabled}
          onClick={() => {
            onChange("");
            onClear?.();
            input.current?.focus();
          }}
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}
