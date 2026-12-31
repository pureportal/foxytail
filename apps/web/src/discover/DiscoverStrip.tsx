import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DiscoverItem } from "@foxytail/contracts";
import type { DiscoverKind } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { Icon } from "../Icon";
import { DiscoverCard, type DiscoverCardActions } from "./DiscoverCard";
import "../discover.css";

function useStripPaging(ready: boolean) {
  const strip = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    const update = () => {
      const start = element.scrollLeft <= 2;
      const end = element.scrollLeft + element.clientWidth >= element.scrollWidth - 2;
      setEdges((current) =>
        current.start === start && current.end === end ? current : { start, end },
      );
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const sizes = new ResizeObserver(update);
    sizes.observe(element);
    return () => {
      element.removeEventListener("scroll", update);
      sizes.disconnect();
    };
  }, [ready]);
  const page = (direction: 1 | -1) => {
    const element = strip.current;
    if (!element) return;
    element.scrollBy({
      left: direction * element.clientWidth * 0.85,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };
  return { strip, edges, page };
}

export function DiscoverStrip({
  api,
  kind,
  title,
  items,
  child,
  followed,
  onOpen,
  onAction,
  children,
}: DiscoverCardActions & {
  api: Api;
  kind: DiscoverKind;
  title: string;
  items: DiscoverItem[] | null;
  onOpen: (item: DiscoverItem) => void;
  children?: ReactNode;
}) {
  const { strip, edges, page } = useStripPaging(Boolean(items?.length));
  return (
    <section className="discover-row" aria-label={title}>
      <header>
        <h2>{title}</h2>
        {children}
        <div className="discover-row-steps">
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Scroll ${title} back`}
            disabled={edges.start}
            onClick={() => page(-1)}
          >
            <Icon name="chevronLeft" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Scroll ${title} forward`}
            disabled={edges.end}
            onClick={() => page(1)}
          >
            <Icon name="chevronRight" />
          </button>
        </div>
      </header>
      {items ? (
        <ul ref={strip} className="discover-strip" data-kind={kind}>
          {items.map((item) => (
            <DiscoverCard
              key={item.id}
              api={api}
              kind={kind}
              item={item}
              child={child}
              followed={followed}
              onOpen={() => onOpen(item)}
              onAction={onAction}
            />
          ))}
        </ul>
      ) : (
        <div className="discover-strip-skeleton" data-kind={kind} aria-hidden="true">
          {Array.from({ length: 8 }, (_, index) => (
            <span key={index}>
              <span className="discover-strip-skeleton-art" />
              <span className="discover-card-title">&nbsp;</span>
              <span className="discover-card-meta">&nbsp;</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
