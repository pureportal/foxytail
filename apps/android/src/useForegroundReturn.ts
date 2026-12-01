import { useEffect, useRef } from "react";
import { AppState } from "react-native";

export function useForegroundReturn(action: () => void) {
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  });
  useEffect(() => {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active" && previous !== "active") latest.current();
      previous = next;
    });
    return () => subscription.remove();
  }, []);
}
