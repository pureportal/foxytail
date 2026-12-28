import { useEffect, useRef } from "react";
import { DeviceEventEmitter } from "react-native";

type DeviceEvent = "foxytailHome" | "foxytailNetwork" | "foxytailNotification";

export function useDeviceEvent(event: DeviceEvent, action: () => void) {
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  });
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(event, () => latest.current());
    return () => subscription.remove();
  }, [event]);
}
