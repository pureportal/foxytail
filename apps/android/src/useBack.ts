import { useEffect, useRef } from "react";
import { BackHandler } from "react-native";

export type ReturnTo = { label: string; action: () => void };

export function useBack(close: () => void, enabled = true) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!enabled) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      latest.current();
      return true;
    });
    return () => subscription.remove();
  }, [enabled]);
}
