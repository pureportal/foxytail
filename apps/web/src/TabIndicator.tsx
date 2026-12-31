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
    const sizes = new ResizeObserver(place);
    const followTabs = () => {
      sizes.disconnect();
      sizes.observe(container);
      for (const tab of container.children) if (tab !== indicator) sizes.observe(tab);
    };
    followTabs();
    const changes = new MutationObserver((records) => {
      if (records.some((record) => record.type === "childList")) followTabs();
      place();
    });
    changes.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-current"],
    });
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      sizes.disconnect();
    };
  }, []);
  return <span ref={element} className="tab-indicator" aria-hidden="true" />;
}
