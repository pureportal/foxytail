import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { Brand } from "./Brand";
import { Icon } from "./Icon";
import "./app-chrome.css";
import {
  grownUpScreens,
  navigationGroups,
  settingsDestination,
  tabBarScreens,
  type Destination,
} from "./navigation";
import { Modal } from "./Modal";
import { Appearance } from "./theme/Appearance";
import { useMediaQuery } from "./useMediaQuery";
import type { Screen } from "./routes";

export const shortcutLabel =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";

export function AppChrome({
  screen,
  navigate,
  connected,
  admin,
  child,
  settings,
  offline,
  assistant,
  onSearch,
  children,
}: {
  screen: Screen;
  navigate: (screen: Screen) => void;
  connected: boolean;
  admin: boolean;
  child: boolean;
  settings: boolean;
  offline: boolean;
  assistant: boolean;
  onSearch: () => void;
  children: ReactNode;
}) {
  const navigation = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const sheet = useId();
  const [appearance, setAppearance] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const tabBar = useMediaQuery("(max-width: 600px)");
  const compact = useMediaQuery("(max-width: 380px)");
  const allowed = ([name]: Destination) =>
    !(
      (name === "Downloads" && !admin) ||
      (name === "Offline" && !offline) ||
      (name === "Ask AI" && !assistant) ||
      (child && grownUpScreens.includes(name))
    );
  const groups = navigationGroups
    .map((group) => ({ ...group, destinations: group.destinations.filter(allowed) }))
    .filter((group) => group.destinations.length > 0);
  const available = groups.flatMap((group) => group.destinations);
  const tabs = available.filter(([name]) => tabBarScreens.includes(name));
  const sheetGroups = [
    ...groups.map((group) => ({
      ...group,
      destinations: group.destinations.filter(([name]) => !tabBarScreens.includes(name)),
    })),
    { label: null, destinations: settings ? [settingsDestination] : [] },
  ].filter((group) => group.destinations.length > 0);
  const sheetActive = sheetGroups.some((group) =>
    group.destinations.some(([name]) => name === screen),
  );
  useEffect(() => {
    setExpanded(false);
    navigation.current
      ?.querySelector('.navigation-sidebar [aria-current="page"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [screen]);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent | PointerEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        event.preventDefault();
        setExpanded(false);
        more.current?.focus();
      } else if (!navigation.current?.contains(event.target as Node)) setExpanded(false);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, [expanded]);
  const destination = ([name, icon]: Destination) => (
    <button
      key={name}
      aria-current={screen === name ? "page" : undefined}
      onClick={() => {
        setExpanded(false);
        navigate(name);
      }}
    >
      {screen === name && (
        <motion.span
          layoutId="navigation-active"
          className="navigation-active"
          transition={{ type: "spring", stiffness: 520, damping: 42 }}
        />
      )}
      <Icon name={icon} />
      <span>{name}</span>
    </button>
  );
  const groupList = (
    list: ReadonlyArray<{ label: string | null; destinations: readonly Destination[] }>,
  ) =>
    list.map((group, index) => (
      <div
        key={group.label ?? `group-${index}`}
        className="navigation-group"
        role={group.label ? "group" : undefined}
        aria-label={group.label ?? undefined}
      >
        {group.label && (
          <span className="navigation-heading" aria-hidden="true">
            {group.label}
          </span>
        )}
        {group.destinations.map(destination)}
      </div>
    ));
  return (
    <>
      {connected && (
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
      )}
      <header className="app-header">
        <a
          className="brand"
          href="/"
          onClick={(event) => {
            if (
              !connected ||
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            event.preventDefault();
            navigate("Home");
          }}
        >
          <Brand />
        </a>
        {connected && (
          <button
            type="button"
            className="command-trigger"
            aria-label="Search titles and pages"
            aria-keyshortcuts="Control+K Meta+K"
            onClick={onSearch}
          >
            <Icon name="search" />
            <span className="command-trigger-label">Search titles and pages</span>
            <kbd>{shortcutLabel}</kbd>
          </button>
        )}
        <div className="app-actions">
          {!(compact && connected && settings) && (
            <button
              type="button"
              className="icon-button"
              aria-label="Appearance"
              onClick={() => setAppearance(true)}
            >
              <Icon name="palette" />
            </button>
          )}
          {children}
        </div>
      </header>
      {connected && (
        <nav
          ref={navigation}
          className="app-navigation"
          aria-label="Main"
          data-expanded={expanded || undefined}
        >
          {tabBar ? (
            <div className="navigation-tabbar">
              {tabs.map(destination)}
              <button
                ref={more}
                type="button"
                className="navigation-more"
                aria-expanded={expanded}
                aria-controls={sheet}
                data-active={sheetActive || undefined}
                onClick={() => setExpanded((value) => !value)}
              >
                {sheetActive && <span className="navigation-active" />}
                <Icon name="more" />
                <span>More</span>
              </button>
              <div id={sheet} className="navigation-sheet">
                {groupList(sheetGroups)}
              </div>
            </div>
          ) : (
            <div className="navigation-sidebar">
              {groupList(groups)}
              {settings && (
                <div className="navigation-footer">{destination(settingsDestination)}</div>
              )}
            </div>
          )}
        </nav>
      )}
      {appearance && (
        <Modal title="Appearance" className="appearance-modal" onClose={() => setAppearance(false)}>
          <Appearance />
        </Modal>
      )}
    </>
  );
}
