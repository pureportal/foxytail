import { useSyncExternalStore } from "react";
import { useWindowDimensions, type LayoutChangeEvent } from "react-native";

let measured: number | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function measureContent({ nativeEvent: { layout } }: LayoutChangeEvent) {
  if (layout.width === measured) return;
  measured = layout.width;
  for (const listener of listeners) listener();
}

export function useContentWidth() {
  const { width } = useWindowDimensions();
  return useSyncExternalStore(subscribe, () => measured) ?? width;
}
