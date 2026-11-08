import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import type { Api } from "@foxytail/sdk";
import type { OfflineLibrary } from "@foxytail/features";

export type OfflineValue = {
  library: OfflineLibrary;
  owner: string | null;
  api: Api | null;
  syncError: string;
  run: (work: () => Promise<void>) => Promise<void>;
  open: () => void;
};

const OfflineContext = createContext<OfflineValue | null>(null);

export function OfflineProvider({
  value,
  children,
}: {
  value: OfflineValue | null;
  children: ReactNode;
}) {
  return <OfflineContext value={value}>{children}</OfflineContext>;
}

export function useOffline() {
  return useContext(OfflineContext);
}

export function useOfflineSnapshot(library: OfflineLibrary) {
  return useSyncExternalStore(library.subscribe, library.getSnapshot);
}
