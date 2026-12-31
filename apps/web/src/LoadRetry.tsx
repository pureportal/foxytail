import { createContext, Fragment, useCallback, useContext, useState, type ReactNode } from "react";

export const LoadFailures = createContext(0);
export const RetryLoad = createContext<(() => void) | null>(null);

export function LoadRetry({ children }: { children: ReactNode }) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return (
    <RetryLoad value={retry}>
      <Fragment key={attempt}>{children}</Fragment>
    </RetryLoad>
  );
}

export function useFailedLoad() {
  const failures = useContext(LoadFailures);
  const retry = useContext(RetryLoad);
  const [known] = useState(failures);
  return failures > known ? retry : null;
}
