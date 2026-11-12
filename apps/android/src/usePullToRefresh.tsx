import { useState } from "react";
import { Platform, RefreshControl } from "react-native";
import { usePalette } from "./palette";

export function usePullToRefresh(
  run: (work: () => Promise<void>) => Promise<void>,
  work: () => Promise<unknown>,
) {
  const palette = usePalette();
  const [refreshing, setRefreshing] = useState(false);
  if (Platform.isTV) return undefined;
  return (
    <RefreshControl
      refreshing={refreshing}
      tintColor={palette.accent}
      colors={[palette.accent]}
      progressBackgroundColor={palette.surface}
      onRefresh={() => {
        setRefreshing(true);
        void run(async () => {
          try {
            await work();
          } finally {
            setRefreshing(false);
          }
        });
      }}
    />
  );
}
