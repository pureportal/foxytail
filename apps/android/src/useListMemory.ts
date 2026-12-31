import { useEffect, useRef } from "react";
import type { FlatList, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

const offsets = new Map<string, number>();

export function useListMemory<Row>(key: string) {
  const list = useRef<FlatList<Row>>(null);
  const offset = useRef(0);
  const remembered = useRef(offsets.get(key) ?? 0);
  useEffect(
    () => () => {
      offsets.set(key, remembered.current || offset.current);
    },
    [key],
  );
  return {
    ref: list,
    scrollEventThrottle: 100,
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      const next = nativeEvent.contentOffset.y;
      const movedUp = next < offset.current;
      const arrived = next >= remembered.current - 1;
      if (movedUp || arrived) remembered.current = 0;
      offset.current = next;
    },
    onContentSizeChange: () => {
      if (remembered.current)
        list.current?.scrollToOffset({ offset: remembered.current, animated: false });
    },
  };
}
