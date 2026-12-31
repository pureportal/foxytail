import { useState } from "react";
import { filterValues } from "@foxytail/features";
import { Icon, type IconName } from "./Icon";
import { SearchField } from "./SearchField";
import { ActiveFilterChip } from "./TitleFilters";

const searchThreshold = 12;
const selectionLimit = 10;

export function MultiValueFilter({
  label,
  values,
  options,
  onChange,
  noun = label.toLowerCase(),
  allowCustom = false,
  icon,
  chipLabel = (value) => value,
}: {
  label: string;
  values: readonly string[];
  options: readonly string[];
  onChange: (values: string[]) => void;
  noun?: string;
  allowCustom?: boolean;
  icon?: IconName;
  chipLabel?: (value: string) => string;
}) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();
  const all = [
    ...new Map([...options, ...values].map((value) => [value.toLowerCase(), value])).values(),
  ];
  const choices = all.filter((value) => value.toLowerCase().includes(normalized));
  const selected = new Set(values.map((value) => value.toLowerCase()));
  const full = values.length >= selectionLimit;
  const custom =
    allowCustom &&
    filterValues([query]).length > 0 &&
    !all.some((value) => value.toLowerCase() === normalized);
  function toggle(value: string) {
    onChange(
      selected.has(value.toLowerCase())
        ? values.filter((entry) => entry.toLowerCase() !== value.toLowerCase())
        : filterValues([...values, value]),
    );
  }
  function addCustom() {
    if (!custom || full) return;
    toggle(query.trim());
    setQuery("");
  }
  if (!all.length && !allowCustom) return null;
  return (
    <fieldset className="filter-section" data-active={values.length > 0 || undefined}>
      <legend>
        {label}
        {values.length > 0 && <span className="title-filters-count">{values.length}</span>}
      </legend>
      {(allowCustom || all.length > searchThreshold) && (
        <form
          className="filter-search"
          onSubmit={(event) => {
            event.preventDefault();
            addCustom();
          }}
        >
          <SearchField label={`Search ${label.toLowerCase()}`} value={query} onChange={setQuery} />
        </form>
      )}
      <div
        className="filter-choices filter-choices-scroll"
        data-searchable={all.length > searchThreshold || undefined}
      >
        {choices.map((value) => (
          <label key={value} className="filter-choice">
            <input
              type="checkbox"
              checked={selected.has(value.toLowerCase())}
              disabled={full && !selected.has(value.toLowerCase())}
              onChange={() => toggle(value)}
            />
            <span>{value}</span>
          </label>
        ))}
        {custom && (
          <button
            type="button"
            className="filter-choice-add button-with-icon"
            disabled={full}
            onClick={addCustom}
          >
            <Icon name="plus" />
            Add “{query.trim()}”
          </button>
        )}
        {!choices.length && !custom && <p className="filter-empty">No matches</p>}
      </div>
      {full && (
        <p role="status" className="filter-note">
          You can select up to {selectionLimit} {label.toLowerCase()}.
        </p>
      )}
      {values.map((value) => (
        <ActiveFilterChip
          key={value}
          label={chipLabel(value)}
          description={`${noun} ${value}`}
          icon={icon}
          onRemove={() =>
            onChange(values.filter((entry) => entry.toLowerCase() !== value.toLowerCase()))
          }
        />
      ))}
    </fieldset>
  );
}
