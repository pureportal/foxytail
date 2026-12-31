import type { Page } from "@playwright/test";

export type LayoutShift = { value: number; moved: string[] };

declare global {
  interface Window {
    layoutShifts: LayoutShift[];
  }
}

export async function recordLayoutShifts(page: Page) {
  await page.addInitScript(() => {
    window.layoutShifts = [];
    const describe = (node: Node | null) => {
      const element = node instanceof Element ? node : node?.parentElement;
      if (!element) return "removed";
      const name = element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30);
      return `${element.tagName.toLowerCase()}.${[...element.classList].join(".")} "${name}"`;
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          value: number;
          sources: { node: Node | null; previousRect: DOMRect; currentRect: DOMRect }[];
        };
        window.layoutShifts.push({
          value: shift.value,
          moved: shift.sources.map(
            ({ node, previousRect, currentRect }) =>
              `${describe(node)} ${Math.round(previousRect.x)},${Math.round(previousRect.y)} → ${Math.round(currentRect.x)},${Math.round(currentRect.y)}`,
          ),
        });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

export async function layoutShifts(page: Page) {
  return page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return window.layoutShifts.filter(({ value }) => value >= 0.002);
  });
}

export async function forgetLayoutShifts(page: Page) {
  await page.evaluate(() => {
    window.layoutShifts = [];
  });
}
