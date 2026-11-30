import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Media from "../specs/NativeMedia";

const AdvancedContext = createContext(false);

export const AdvancedSettingsProvider = AdvancedContext.Provider;

export function useAdvancedPreference(run: (work: () => Promise<void>) => Promise<void>) {
  const [advanced, setAdvanced] = useState(false);
  useEffect(() => {
    void run(async () => setAdvanced(await Media.advancedSettings()));
  }, [run]);
  const change = (value: boolean) => {
    setAdvanced(value);
    void run(() => Media.saveAdvancedSettings(value));
  };
  return [advanced, change] as const;
}

export function useAdvanced() {
  return useContext(AdvancedContext);
}

export function Advanced({ children }: { children: ReactNode }) {
  return useAdvanced() ? children : null;
}
