import { useEffect } from "react";
import { BackHandler } from "react-native";

export function useBack(close: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [close, enabled]);
}
