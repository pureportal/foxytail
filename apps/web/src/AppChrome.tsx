import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { Brand } from "./Brand";
import { Icon, type IconName } from "./Icon";
import "./app-chrome.css";
import { Modal } from "./Modal";
import { Appearance } from "./theme/Appearance";
import type { Screen } from "./routes";

const primary = [
  ["Library", "home"],
  ["Movies", "movies"],
  ["Series", "series"],
  ["Discover", "discover"],
] as const satisfies ReadonlyArray<readonly [Screen, IconName]>;

const secondary = [
  ["Music", "music"],
  ["Books", "book"],
  ["Collections", "collections"],
  ["Offline", "offline"],
  ["Requests", "requests"],
  ["Downloads", "download"],
  ["Settings", "settings"],
] as const satisfies ReadonlyArray<readonly [Screen, IconName]>;

export const shortcutLabel =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";

export function AppChrome({
  screen,
  navigate,
  connected,
  admin,
  child,
  offline,
  onSearch,
  children,
}: {
  screen: Screen;
  navigate: (screen: Screen) => void;
  connected: boolean;
  admin: boolean;
  child: boolean;
  offline: boolean;
  onSearch: () => void;
  children: ReactNode;
}) {
  const navigation = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const sheet = useId();
  const [appearance, setAppearance] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const restricted = (name: Screen) =>
    (name === "Downloads" && !admin) ||
    (name === "Offline" && !offline) ||
    (child && (name === "Discover" || name === "Requests"));
  const destinations = primary.filter(([name]) => !restricted(name));
  const extras = secondary.filter(([name]) => !restricted(name));
  const secondaryActive = extras.some(([name]) => name === screen);
  useEffect(() => {
    setExpanded(false);
    navigation.current
      ?.querySelector('[aria-current="page"]')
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
  const destination = ([name, icon]: readonly [Screen, IconName]) => (
    <button
      key={name}
      className={
        name === "Music"
          ? "navigation-group"
          : name === "Settings"
            ? "navigation-settings"
            : undefined
      }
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
            navigate("Library");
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
          <button
            type="button"
            className="icon-button"
            aria-label="Appearance"
            onClick={() => setAppearance(true)}
          >
            <Icon name="palette" />
          </button>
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
          {destinations.map(destination)}
          <button
            ref={more}
            type="button"
            className="navigation-more"
            aria-expanded={expanded}
            aria-controls={sheet}
            data-active={secondaryActive || undefined}
            onClick={() => setExpanded((value) => !value)}
          >
            {secondaryActive && <span className="navigation-active" />}
            <Icon name="more" />
            <span>More</span>
          </button>
          <div id={sheet} className="navigation-sheet">
            {extras.map(destination)}
          </div>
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
