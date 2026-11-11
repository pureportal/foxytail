import { useLayoutEffect, useRef } from "react";

export function TabIndicator() {
  const element = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const indicator = element.current!;
    const container = indicator.parentElement!;
    const place = () => {
      const active = container.querySelector<HTMLElement>(':scope > [aria-current="page"]');
      indicator.hidden = !active;
      if (!active) return;
      indicator.style.width = `${active.offsetWidth}px`;
      indicator.style.height = `${active.offsetHeight}px`;
      indicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
      const start = active.offsetLeft;
      const end = start + active.offsetWidth;
      if (start < container.scrollLeft || end > container.scrollLeft + container.clientWidth)
        container.scrollLeft = start - (container.clientWidth - active.offsetWidth) / 2;
    };
    place();
    const frame = requestAnimationFrame(() => (indicator.dataset.ready = "true"));
    const changes = new MutationObserver(place);
    changes.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-current"],
    });
    const sizes = new ResizeObserver(place);
    sizes.observe(container);
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      sizes.disconnect();
    };
  }, []);
  return <span ref={element} className="tab-indicator" aria-hidden="true" />;
}
