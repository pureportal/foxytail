import { createContext, useContext, useState, type ReactNode } from "react";

const storageKey = "foxytail.settings.advanced";
const AdvancedContext = createContext(false);

export const AdvancedSettingsProvider = AdvancedContext.Provider;

export function useAdvancedPreference() {
  const [advanced, setAdvanced] = useState(() => localStorage.getItem(storageKey) === "true");
  const change = (value: boolean) => {
    localStorage.setItem(storageKey, String(value));
    setAdvanced(value);
  };
  return [advanced, change] as const;
}

export function useAdvanced() {
  return useContext(AdvancedContext);
}

export function Advanced({ children }: { children: ReactNode }) {
  return useAdvanced() ? children : null;
}
