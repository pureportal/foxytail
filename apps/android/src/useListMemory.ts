import { useEffect, useRef, useState } from "react";
import type { FlatList, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

type Memory = { offset: number; focus: string };

const memories = new Map<string, Memory>();

export function useListMemory<Row>(key: string) {
  const list = useRef<FlatList<Row>>(null);
  const offset = useRef(0);
  const [memory, setMemory] = useState<Memory | null>(() => memories.get(key) ?? null);
  const pending = useRef(memory?.offset ?? 0);
  useEffect(
    () => () => {
      if (!memories.has(key) && offset.current > 0)
        memories.set(key, { offset: offset.current, focus: "" });
    },
    [key],
  );
  return {
    focusProps(id: string) {
      if (id !== memory?.focus) return {};
      return {
        preferredFocus: true,
        onFocused: () => {
          if (memories.get(key) === memory) memories.delete(key);
          setMemory(null);
        },
      };
    },
    remember(focus: string) {
      const saved = { offset: offset.current, focus };
      memories.set(key, saved);
      pending.current = saved.offset;
      setMemory(saved);
    },
    listProps: {
      ref: list,
      scrollEventThrottle: 100,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current = event.nativeEvent.contentOffset.y;
      },
      onContentSizeChange: (_width: number, height: number) => {
        if (!pending.current || height < pending.current) return;
        list.current?.scrollToOffset({ offset: pending.current, animated: false });
        offset.current = pending.current;
        pending.current = 0;
        memories.delete(key);
      },
    },
  };
}
