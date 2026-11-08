import { useId, useState } from "react";
import { filterValues } from "@foxytail/features";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { SearchField } from "./SearchField";
import "./multi-value-filter.css";

export function MultiValueFilter({
  label,
  values,
  options,
  onChange,
  allowCustom = false,
}: {
  label: string;
  values: readonly string[];
  options: readonly string[];
  onChange: (values: string[]) => void;
  allowCustom?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const id = useId();
  const normalized = query.trim().toLowerCase();
  const choices = [
    ...new Map([...options, ...values].map((value) => [value.toLowerCase(), value])).values(),
  ].filter((value) => value.toLowerCase().includes(normalized));
  const selected = new Set(values.map((value) => value.toLowerCase()));
  const custom =
    allowCustom &&
    filterValues([query]).length > 0 &&
    ![...values, ...options].some((value) => value.toLowerCase() === normalized);
  function toggle(value: string) {
    onChange(
      selected.has(value.toLowerCase())
        ? values.filter((entry) => entry.toLowerCase() !== value.toLowerCase())
        : filterValues([...values, value]),
    );
  }
  function addCustom() {
    if (!custom || values.length >= 10) return;
    toggle(query.trim());
    setQuery("");
  }
  if (!options.length && !values.length && !allowCustom) return null;
  return (
    <>
      <button
        type="button"
        className="multi-filter-trigger button-with-icon"
        aria-label={label}
        aria-haspopup="dialog"
        data-active={values.length > 0 || undefined}
        onClick={() => {
          setQuery("");
          setOpen(true);
        }}
      >
        {label}
        {values.length > 0 && <span>{values.length}</span>}
        <Icon name="chevronDown" />
      </button>
      {open && (
        <Modal title={label} className="multi-filter-dialog" onClose={() => setOpen(false)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              addCustom();
            }}
          >
            <SearchField
              label={`Search ${label.toLowerCase()}`}
              value={query}
              onChange={setQuery}
            />
          </form>
          <div className="multi-filter-options" role="group" aria-label={label}>
            {choices.map((value, index) => (
              <label key={value} htmlFor={`${id}-${index}`}>
                <input
                  id={`${id}-${index}`}
                  type="checkbox"
                  checked={selected.has(value.toLowerCase())}
                  disabled={values.length >= 10 && !selected.has(value.toLowerCase())}
                  onChange={() => toggle(value)}
                />
                <span>{value}</span>
              </label>
            ))}
            {custom && (
              <button
                type="button"
                className="button-with-icon"
                disabled={values.length >= 10}
                onClick={addCustom}
              >
                <Icon name="plus" />
                Add “{query.trim()}”
              </button>
            )}
            {!choices.length && !custom && <p>No matches</p>}
          </div>
          {values.length >= 10 && (
            <p role="status">You can select up to 10 {label.toLowerCase()}.</p>
          )}
          <div className="multi-filter-actions">
            <button type="button" disabled={!values.length} onClick={() => onChange([])}>
              Clear {label.toLowerCase()}
            </button>
            <button type="button" className="primary" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
