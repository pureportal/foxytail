import { useCallback, useState } from "react";
import { message } from "@foxytail/features";

export type Run = (work: () => Promise<void>) => Promise<void>;

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const act = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, act };
}
