import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../Icon";

const ActionsSlot = createContext<HTMLElement | null>(null);

export function SettingsActions({ children }: { children: ReactNode }) {
  const slot = useContext(ActionsSlot);
  return slot && createPortal(children, slot);
}

export function SettingsPage({
  title,
  onBack,
  backDisabled,
  children,
}: {
  title: string;
  onBack: (() => void) | null;
  backDisabled: boolean;
  children: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <>
      <header className="settings-page-header">
        {onBack ? (
          <>
            <button
              className="icon-button"
              aria-label="All settings"
              disabled={backDisabled}
              onClick={onBack}
            >
              <Icon name="back" />
            </button>
            <h1>{title}</h1>
          </>
        ) : (
          <h2>{title}</h2>
        )}
        <div ref={setSlot} className="settings-page-actions" />
      </header>
      <ActionsSlot value={slot}>{children}</ActionsSlot>
    </>
  );
}
