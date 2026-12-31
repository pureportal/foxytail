import { useLayoutEffect, useRef } from "react";

export function useCatalogFocus<List extends HTMLElement = HTMLUListElement>(
  selected: string | undefined,
) {
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<List>(null);
  const previous = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (selected) {
      heading.current?.focus();
    } else if (previous.current) {
      const entry = Array.from(list.current?.children ?? []).find(
        (element) => (element as HTMLElement).dataset.mediaId === previous.current,
      );
      entry?.querySelector("button")?.focus();
    }
    previous.current = selected;
  }, [selected]);
  return { heading, list };
}
