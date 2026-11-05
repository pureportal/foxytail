import { useEffect, useRef, useState } from "react";
import type { Identity } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import type { Navigate, Route, Screen } from "./routes";
import {
  browsingScope,
  readBrowsingPreference,
  rememberedScreens,
  rememberedSearch,
  saveBrowsingPreference,
} from "./browsingPreferences";

export function useRememberedBrowsing(
  origin: string,
  identity: Identity | null,
  route: Route,
  navigate: Navigate,
  enabled: boolean,
) {
  const remembered = useRef<Partial<Record<Screen, string>>>({});
  const loadedScope = useRef<{ key: string; unlocked: boolean } | null>(null);
  const key = browsingScope(origin, identity);
  const unlocked = Boolean(identity?.unlocked);
  useEffect(() => {
    if (!enabled || !key) {
      loadedScope.current = null;
      remembered.current = {};
      return;
    }
    if (loadedScope.current?.key !== key || loadedScope.current.unlocked !== unlocked) {
      const previous = loadedScope.current;
      const changingProfile = previous !== null && previous.key !== key;
      const locking = previous?.unlocked && !unlocked;
      loadedScope.current = { key, unlocked };
      remembered.current = {};
      if (!unlocked) {
        for (const screen of rememberedScreens) {
          const saved = readBrowsingPreference(key, screen);
          if (saved !== null) remembered.current[screen] = rememberedSearch(screen, saved)!;
        }
      }
      const search =
        changingProfile || locking
          ? (remembered.current[route.screen] ?? "")
          : route.search || remembered.current[route.screen] || "";
      remembered.current[route.screen] = search;
      if (search !== route.search) {
        navigate({ ...route, search }, { replace: true });
        return;
      }
    }
    remembered.current[route.screen] = route.search;
    if (!unlocked && !route.detail) {
      const saved = rememberedSearch(route.screen, route.search);
      if (saved !== null) saveBrowsingPreference(key, route.screen, saved);
    }
  }, [key, unlocked, route, navigate, enabled]);
  return remembered;
}

export function useBrowsingChoice<T extends string>(
  api: Api,
  name: string,
  choices: readonly T[],
  initial: T,
) {
  const key = browsingScope(api.origin || window.location.origin, api.identity);
  const read = () => {
    const saved = readBrowsingPreference(key, name);
    return choices.find((choice) => choice === saved) ?? initial;
  };
  const [state, setState] = useState(() => ({ key, value: read() }));
  const value = state.key === key ? state.value : read();
  const select = (value: T) => {
    setState({ key, value });
    saveBrowsingPreference(key, name, value);
  };
  return [value, select] as const;
}
