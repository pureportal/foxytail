import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { resolutionLabel } from "@foxytail/features";
import { Icon, type IconName } from "./Icon";
import { SearchField } from "./SearchField";
import { OrderMenu } from "./OrderMenu";
import "./title-filters.css";

const FilterSheet = createContext<{ chips: HTMLElement | null } | null>(null);

const choiceLimit = 12;

function FilterChip({
  label,
  description = label,
  icon,
  onRemove,
}: {
  label: string;
  description?: string;
  icon?: IconName;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      className="title-filter-chip"
      aria-label={`Remove ${description}`}
      onClick={(event) => {
        const filters = event.currentTarget.closest(".title-filters");
        const chips = [...(filters?.querySelectorAll<HTMLElement>(".title-filter-chip") ?? [])];
        const index = chips.indexOf(event.currentTarget);
        const next =
          chips[index + 1] ??
          chips[index - 1] ??
          filters?.querySelector<HTMLElement>('form[role="search"] input');
        onRemove();
        next?.focus();
      }}
    >
      {icon && <Icon name={icon} />}
      <span>{label}</span>
      <Icon name="close" />
    </button>
  );
}

export function ActiveFilterChip(props: {
  label: string;
  description?: string;
  icon?: IconName;
  onRemove: () => void;
}) {
  const chips = useContext(FilterSheet)?.chips;
  return chips ? createPortal(<FilterChip {...props} />, chips) : null;
}

export function TitleFilters({
  label,
  searchLabel,
  placeholder,
  query,
  onQuery,
  onSearch,
  sort,
  active,
  onClear,
  actions,
  quick,
  selections = [],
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
  onClear: () => void;
  actions?: ReactNode;
  quick?: ReactNode;
  selections?: {
    kind: string;
    value: string;
    label?: string;
    icon?: IconName;
    onRemove: () => void;
  }[];
  children: ReactNode;
}) {
  const heading = useId();
  const form = useRef<HTMLFormElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [chips, setChips] = useState<HTMLElement | null>(null);
  const context = useMemo(() => ({ chips }), [chips]);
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
  useEffect(() => {
    const dialog = sheet.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <div className="title-filters">
      <div className="title-toolbar">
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
        {quick && (
          <div className="title-quick-filters" role="group" aria-label="Quick filters">
            {quick}
            {active > 0 && (
              <button type="button" className="title-filters-clear" onClick={onClear}>
                Clear all
              </button>
            )}
          </div>
        )}
        <div className="title-toolbar-controls">
          <button
            type="button"
            className="title-filters-button"
            aria-haspopup="dialog"
            aria-expanded={open}
            data-active={active > 0 || undefined}
            onClick={() => setOpen(true)}
          >
            <Icon name="filter" />
            <span>Filters</span>
            {active > 0 && <span className="title-filters-count">{active}</span>}
          </button>
          {sort && <OrderMenu {...sort} />}
        </div>
      </div>
      <div className="title-filter-chips" role="group" aria-label="Active filters">
        {selections.map((selection) => (
          <FilterChip
            key={`${selection.kind}:${selection.value}`}
            label={selection.label ?? selection.value}
            description={`${selection.kind} ${selection.value}`}
            icon={selection.icon}
            onRemove={selection.onRemove}
          />
        ))}
        <span ref={setChips} className="title-filter-chip-slot" />
        {active > 0 && (
          <button type="button" className="title-filters-clear" onClick={onClear}>
            Clear all
          </button>
        )}
      </div>
      <dialog
        ref={sheet}
        className="filter-sheet"
        aria-labelledby={heading}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        <div className="filter-sheet-panel">
          <div className="filter-sheet-heading">
            <h2 id={heading}>Filters</h2>
            <button
              type="button"
              className="icon-button"
              aria-label="Close filters"
              onClick={() => setOpen(false)}
            >
              <Icon name="close" />
            </button>
          </div>
          <div className="filter-sheet-body">
            <FilterSheet.Provider value={context}>{children}</FilterSheet.Provider>
          </div>
          <div className="filter-sheet-actions">
            <button type="button" disabled={active === 0} onClick={onClear}>
              Clear all
            </button>
            <button type="button" className="primary" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

export function FilterSelect({
  label,
  value,
  options,
  onChange,
  quick = [],
}: {
  label: string;
  value: string;
  options: ReadonlyArray<readonly [string, string]>;
  onChange: (value: string) => void;
  quick?: readonly string[];
}) {
  const name = useId();
  const fallback = options[0]?.[0] ?? "";
  const selected = options.find(([option]) => option === value)?.[1] ?? value;
  return (
    <fieldset className="filter-section" data-active={value !== fallback || undefined}>
      <legend>{label}</legend>
      {options.length <= choiceLimit ? (
        <div className="filter-choices">
          {options.map(([option, text]) => (
            <label key={option} className="filter-choice">
              <input
                type="radio"
                name={name}
                value={option}
                checked={option === value}
                onChange={() => onChange(option)}
              />
              <span>{text}</span>
            </label>
          ))}
        </div>
      ) : (
        <select
          className="filter-select"
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          {options.map(([option, text]) => (
            <option key={option} value={option}>
              {text}
            </option>
          ))}
        </select>
      )}
      {value !== fallback && !quick.includes(value) && (
        <ActiveFilterChip
          label={`${label}: ${selected}`}
          description={`${label} ${selected}`}
          onRemove={() => onChange(fallback)}
        />
      )}
    </fieldset>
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
      quick={["2160"]}
    />
  );
}

export function FilterToggle({
  label,
  icon,
  pressed,
  onChange,
}: {
  label: string;
  icon?: IconName;
  pressed: boolean;
  onChange: (pressed: boolean) => void;
}) {
  const inSheet = useContext(FilterSheet) !== null;
  if (inSheet)
    return (
      <>
        <label className="filter-switch">
          <span>{label}</span>
          <input
            type="checkbox"
            role="switch"
            checked={pressed}
            onChange={(event) => onChange(event.target.checked)}
          />
        </label>
        {pressed && <ActiveFilterChip label={label} onRemove={() => onChange(false)} />}
      </>
    );
  return (
    <button
      type="button"
      className="title-filter-toggle"
      aria-pressed={pressed}
      data-icon={icon ? "" : undefined}
      onClick={() => onChange(!pressed)}
    >
      <Icon name={icon ?? "check"} />
      {label}
    </button>
  );
}
