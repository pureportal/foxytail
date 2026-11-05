import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { resolutionLabel } from "@foxytail/features";
import { Icon, type IconName } from "./Icon";
import { SearchField } from "./SearchField";
import { OrderMenu } from "./OrderMenu";
import "./title-filters.css";

export function TitleFilters({
  label,
  searchLabel,
  placeholder,
  query,
  onQuery,
  onSearch,
  sort,
  active,
  initiallyExpanded = active > 0,
  onClear,
  actions,
  selections,
  children,
}: {
  label: string;
  searchLabel: string;
  placeholder?: string;
  query: string;
  onQuery: (query: string) => void;
  onSearch: () => void;
  sort?: { value: string; options: Record<string, string>; onChange: (sort: string) => void };
  active: number;
  initiallyExpanded?: boolean;
  onClear: () => void;
  actions?: ReactNode;
  selections?: {
    kind: string;
    value: string;
    label?: string;
    icon?: IconName;
    onRemove: () => void;
  }[];
  children: ReactNode;
}) {
  const panel = useId();
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(initiallyExpanded);
  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.target as Element | null)?.closest("input, textarea, select, [contenteditable]"))
        return;
      const input = form.current?.querySelector("input");
      if (!input?.checkVisibility() || document.querySelector("dialog[open]")) return;
      const center = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      if (center && !form.current?.closest(".app-content")?.contains(center)) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);
  return (
    <div className="title-filters">
      <div className="title-filters-row">
        <div className="title-filters-bar">
          <form
            ref={form}
            role="search"
            aria-label={label}
            onSubmit={(event) => {
              event.preventDefault();
              onSearch();
            }}
          >
            <SearchField
              label={searchLabel}
              placeholder={placeholder}
              value={query}
              onChange={onQuery}
              shortcut="/"
            />
          </form>
          {actions}
        </div>
        <div className="title-filters-tools">
          <button
            type="button"
            className="title-filters-toggle"
            aria-expanded={open}
            aria-controls={panel}
            data-active={active > 0 || undefined}
            onClick={() => setOpen((value) => !value)}
          >
            <Icon name="filter" />
            <span className="title-filters-toggle-label">Filters</span>
            {active > 0 && <span className="title-filters-count">{active}</span>}
          </button>
          {sort && <OrderMenu {...sort} />}
        </div>
        <div id={panel} className="title-filters-panel" data-open={open || undefined}>
          {children}
          {active > 0 && (
            <button type="button" className="title-filters-clear" onClick={onClear}>
              <Icon name="close" />
              Clear filters
            </button>
          )}
        </div>
      </div>
      {selections && selections.length > 0 && (
        <div className="title-filter-selections" role="group" aria-label="Selected filters">
          {selections.map((selection) => (
            <button
              key={`${selection.kind}:${selection.value}`}
              type="button"
              className="title-filter-chip"
              aria-label={`Remove ${selection.kind} ${selection.value}`}
              onClick={(event) => {
                const next =
                  event.currentTarget.previousElementSibling ??
                  event.currentTarget.nextElementSibling;
                selection.onRemove();
                if (next instanceof HTMLElement) next.focus();
                else form.current?.querySelector("input")?.focus();
              }}
            >
              <Icon name={selection.icon ?? (selection.kind === "tag" ? "tag" : "movies")} />
              <span>{selection.label ?? selection.value}</span>
              <Icon name="close" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: ReadonlyArray<readonly [string, string]>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="title-filter" data-active={value !== (options[0]?.[0] ?? "") || undefined}>
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ResolutionFilter({
  available,
  value,
  onChange,
}: {
  available: readonly number[];
  value: number | null;
  onChange: (resolution: number | null) => void;
}) {
  if (available.length < 2 && value === null) return null;
  const choices = value !== null && !available.includes(value) ? [value, ...available] : available;
  return (
    <FilterSelect
      label="Resolution"
      value={value === null ? "" : String(value)}
      options={[
        ["", "Any resolution"],
        ...choices.map((choice) => [String(choice), resolutionLabel(choice)] as const),
      ]}
      onChange={(choice) => onChange(choice ? Number(choice) : null)}
    />
  );
}

export function FilterToggle({
  label,
  pressed,
  onChange,
}: {
  label: string;
  pressed: boolean;
  onChange: (pressed: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="title-filter-toggle"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
    >
      <Icon name="check" />
      {label}
    </button>
  );
}
