import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Brand } from "./Brand";
import { Icon, type IconName } from "./Icon";
import "./app-chrome.css";
import { Modal } from "./Modal";
import { Appearance } from "./theme/Appearance";
import type { Screen } from "./routes";

const primary = [
  ["Library", "library"],
  ["Movies", "movies"],
  ["Series", "series"],
  ["Discover", "discover"],
] as const satisfies ReadonlyArray<readonly [Screen, IconName]>;

const secondary = [
  ["Music", "music"],
  ["Collections", "collections"],
  ["Requests", "requests"],
  ["Downloads", "download"],
  ["Settings", "settings"],
] as const satisfies ReadonlyArray<readonly [Screen, IconName]>;

export function AppChrome({
  screen,
  navigate,
  connected,
  admin,
  children,
}: {
  screen: Screen;
  navigate: (screen: Screen) => void;
  connected: boolean;
  admin: boolean;
  children: ReactNode;
}) {
  const navigation = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const sheet = useId();
  const [appearance, setAppearance] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const extras = secondary.filter(([name]) => name !== "Downloads" || admin);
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
          {primary.map(destination)}
          <button
            ref={more}
            type="button"
            className="navigation-more"
            aria-expanded={expanded}
            aria-controls={sheet}
            data-active={secondaryActive || undefined}
            onClick={() => setExpanded((value) => !value)}
          >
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
