import { Activity, useLayoutEffect, useRef, type ReactNode } from "react";
import { LoadRetry } from "./LoadRetry";
import { PageTransition } from "./Reveal";
import { ScreenLoader } from "./ScreenLoader";

export function KeptScreen({ active, children }: { active: boolean; children: ReactNode }) {
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!active) {
      focused.current = document.activeElement;
      return;
    }
    if (focused.current instanceof HTMLElement) focused.current.focus({ preventScroll: true });
    focused.current = null;
  }, [active]);
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <PageTransition>
        <ScreenLoader>
          <LoadRetry>{children}</LoadRetry>
        </ScreenLoader>
      </PageTransition>
    </Activity>
  );
}
