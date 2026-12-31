import { useEffect, useEffectEvent, useState } from "react";
import type { AmbientSettings } from "@foxytail/features";
import { isWindows } from "../../native";
import { readAmbientSettings, saveAmbientSettings } from "./desktopAmbient";

export type AmbientPlayer = {
  settings: AmbientSettings;
  change: (settings: AmbientSettings) => void;
};

export function useAmbientPlayer(onError: (error: unknown) => void): AmbientPlayer | null {
  const [settings, setSettings] = useState<AmbientSettings | null>(null);
  const failed = useEffectEvent(onError);
  useEffect(() => {
    if (!isWindows()) return;
    let live = true;
    readAmbientSettings().then((loaded) => live && setSettings(loaded), failed);
    return () => {
      live = false;
    };
  }, []);
  if (!settings?.controllers.length) return null;
  return {
    settings,
    change: (next) => {
      setSettings(next);
      saveAmbientSettings(next).catch(onError);
    },
  };
}
