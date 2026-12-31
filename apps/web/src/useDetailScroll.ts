import { useCallback, useLayoutEffect, useRef } from "react";

export function useDetailScroll(detail: string | null) {
  const shown = useRef(detail);
  const list = useRef(0);
  useLayoutEffect(() => {
    if (shown.current === detail) return;
    shown.current = detail;
    window.scrollTo(0, detail ? 0 : list.current);
  }, [detail]);
  return useCallback(() => {
    if (!shown.current) list.current = window.scrollY;
  }, []);
}
