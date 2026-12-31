import { useEffect, useRef, type KeyboardEvent } from "react";
import { Icon } from "../Icon";
import { settingsGroups, settingsSlug, type SettingsPageName } from "./pages";

const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

export function SettingsNav({
  id,
  groups,
  page,
  busy,
  advanced,
  admin,
  onPage,
  onAdvanced,
}: {
  id: string;
  groups: ReturnType<typeof settingsGroups>;
  page: SettingsPageName | null;
  busy: boolean;
  advanced: boolean;
  admin: boolean;
  onPage: (page: SettingsPageName) => void;
  onAdvanced: (advanced: boolean) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const names = groups.flatMap((group) => group.pages.map((entry) => entry.name));
  useEffect(() => {
    if (page)
      nav.current
        ?.querySelector('[role="tab"][aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [page]);
  const move = (event: KeyboardEvent) => {
    const tabs = Array.from(nav.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
    const index = tabs.indexOf(event.target as HTMLButtonElement);
    const next =
      event.key in steps
        ? (index + steps[event.key]! + names.length) % names.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? names.length - 1
            : null;
    if (next === null || index < 0 || busy) return;
    event.preventDefault();
    if (page) onPage(names[next]!);
    tabs[next]?.focus();
  };
  return (
    <nav ref={nav} className="settings-nav" aria-label="Settings sections">
      <div className="settings-nav-groups">
        {groups.map((group) => (
          <div key={group.name} className="settings-group">
            <h2 id={`${id}-${group.name}-group`}>{group.name}</h2>
            <div
              role="tablist"
              aria-orientation="vertical"
              aria-labelledby={`${id}-${group.name}-group`}
              onKeyDown={move}
            >
              {group.pages.map((entry) => (
                <button
                  key={entry.name}
                  role="tab"
                  id={`${id}-${settingsSlug(entry.name)}-tab`}
                  aria-controls={`${id}-${settingsSlug(entry.name)}-panel`}
                  aria-selected={page === entry.name}
                  tabIndex={page === entry.name || (!page && entry.name === names[0]) ? 0 : -1}
                  disabled={busy && page !== entry.name}
                  onClick={() => onPage(entry.name)}
                >
                  <Icon name={entry.icon} />
                  <span>{entry.name}</span>
                  <Icon name="chevronRight" />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {admin && (
        <label className="settings-advanced">
          <span>Advanced settings</span>
          <input
            type="checkbox"
            role="switch"
            checked={advanced}
            onChange={(event) => onAdvanced(event.target.checked)}
          />
        </label>
      )}
    </nav>
  );
}
