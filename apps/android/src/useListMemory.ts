import { useEffect, useRef } from "react";
import type { FlatList, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

const offsets = new Map<string, number>();

export function useListMemory<Row>(key: string) {
  const list = useRef<FlatList<Row>>(null);
  const offset = useRef(0);
  const pending = useRef(offsets.get(key) ?? 0);
  useEffect(
    () => () => {
      offsets.set(key, offset.current);
    },
    [key],
  );
  return {
    ref: list,
    scrollEventThrottle: 100,
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = event.nativeEvent.contentOffset.y;
      if (offset.current > 0) pending.current = 0;
    },
    onContentSizeChange: (_width: number, height: number) => {
      if (!pending.current || height < pending.current) return;
      list.current?.scrollToOffset({ offset: pending.current, animated: false });
      offset.current = pending.current;
      pending.current = 0;
    },
  };
}
