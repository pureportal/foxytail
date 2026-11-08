export type Direction = "up" | "down" | "left" | "right";

const focusable =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable="true"]';
const interactive = 'a[href], button, input, select, textarea, summary, [contenteditable="true"]';
const areas = "dialog, nav, header, main, aside";
const sections = `${areas}, [role="tabpanel"]`;
const sectionEntry = 'nav [aria-current="page"], [role="tablist"] [aria-selected="true"]';
const lastFocus = new WeakMap<Element, HTMLElement>();

type Candidate = { element: HTMLElement; rect: DOMRect };

function landmark(element: Element) {
  let outer: Element | null = null;
  for (let area = element.closest(areas); area; area = area.parentElement?.closest(areas) ?? null)
    outer = area;
  return outer;
}

export function rememberFocus(element: Element) {
  const area = landmark(element);
  if (area && element instanceof HTMLElement) lastFocus.set(area, element);
}

function eligible(element: Element): element is HTMLElement {
  if (!(element instanceof HTMLElement) || element.tabIndex < 0) return false;
  if ("disabled" in element && element.disabled) return false;
  if (element.closest("[inert], [aria-hidden='true']")) return false;
  const rect = element.getBoundingClientRect();
  if (!element.getClientRects().length || rect.bottom + scrollY <= 0 || rect.right + scrollX <= 0)
    return false;
  return getComputedStyle(element).visibility !== "hidden";
}

function covers(outer: DOMRect, inner: DOMRect) {
  return (
    outer.width * outer.height > inner.width * inner.height &&
    inner.left >= outer.left - 1 &&
    inner.right <= outer.right + 1 &&
    inner.top >= outer.top - 1 &&
    inner.bottom <= outer.bottom + 1
  );
}

function candidates(root: ParentNode) {
  const elements = [...root.querySelectorAll(focusable)].filter(eligible);
  const targets = elements
    .filter(
      (element) =>
        element.matches(interactive) ||
        !elements.some((other) => other !== element && element.contains(other)),
    )
    .map((element) => ({ element, rect: element.getBoundingClientRect() }));
  return targets.filter(
    ({ element, rect }) =>
      !targets.some(
        (other) =>
          other.element !== element &&
          other.element.matches(interactive) &&
          covers(other.rect, rect),
      ),
  );
}

function scope(): ParentNode {
  const dialogs = document.querySelectorAll("dialog[open]");
  return dialogs[dialogs.length - 1] ?? document;
}

function beyond(section: DOMRect, from: DOMRect, direction: Direction) {
  if (direction === "right") return section.left >= from.right - 1;
  if (direction === "left") return section.right <= from.left + 1;
  if (direction === "down") return section.top >= from.bottom - 1;
  return section.bottom <= from.top + 1;
}

function measure(from: DOMRect, to: DOMRect, direction: Direction, aligned: boolean) {
  const horizontal = direction === "left" || direction === "right";
  const gap = {
    right: to.left - from.right,
    left: from.left - to.right,
    down: to.top - from.bottom,
    up: from.top - to.bottom,
  }[direction];
  const advances = {
    right: to.right > from.right,
    left: to.left < from.left,
    down: to.bottom > from.bottom,
    up: to.top < from.top,
  }[direction];
  const slack = Math.min(8, (horizontal ? from.width : from.height) / 4);
  if (gap < -slack || !advances) return null;
  const overlap = horizontal
    ? Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top)
    : Math.min(from.right, to.right) - Math.max(from.left, to.left);
  if (horizontal && aligned && overlap <= 0) return null;
  return { score: Math.max(0, gap) + Math.max(0, -overlap) * 3, overlap: Math.max(0, overlap) };
}

function preferred(container: ParentNode, selector: string) {
  const element = container.querySelector(selector);
  return element && eligible(element) ? element : null;
}

function enter(origin: Element, target: HTMLElement) {
  const tablist = target.closest('[role="tablist"]');
  if (tablist && !tablist.contains(origin))
    return preferred(tablist, '[aria-selected="true"]') ?? target;
  const nav = target.closest("nav");
  if (nav && !nav.contains(origin)) {
    const current = preferred(nav, '[aria-current="page"]');
    if (current) return current;
  }
  const area = landmark(target);
  if (!area || area === landmark(origin)) return target;
  const last = lastFocus.get(area);
  if (last?.isConnected && eligible(last)) return last;
  return preferred(area, sectionEntry) ?? target;
}

function start(root: ParentNode, available: Candidate[]) {
  if (root === document) {
    const current = preferred(document, "nav [aria-current='page']");
    if (current) return current;
  }
  return (
    available.find(({ rect }) => rect.top >= 0 && rect.bottom <= innerHeight)?.element ??
    available[0]?.element ??
    null
  );
}

function edge(rect: DOMRect, direction: Direction) {
  const { left, right, top, bottom } = rect;
  if (direction === "down") return new DOMRect(left, top, rect.width, 0);
  if (direction === "up") return new DOMRect(left, bottom, rect.width, 0);
  if (direction === "right") return new DOMRect(left, top, 0, rect.height);
  return new DOMRect(right, top, 0, rect.height);
}

function closest(origin: Element, from: DOMRect, available: Candidate[], direction: Direction) {
  const section = origin.closest(sections);
  let best: (Candidate & { score: number; overlap: number }) | null = null;
  for (const candidate of available) {
    const candidateSection = candidate.element.closest(sections);
    const aligned =
      !candidateSection ||
      candidateSection === section ||
      candidateSection.contains(origin) ||
      Boolean(section?.contains(candidate.element));
    if (!aligned && !beyond(candidateSection!.getBoundingClientRect(), from, direction)) continue;
    const measured = measure(from, candidate.rect, direction, aligned);
    if (
      measured &&
      (!best ||
        measured.score < best.score - 1 ||
        (Math.abs(measured.score - best.score) <= 1 && measured.overlap > best.overlap))
    )
      best = { ...candidate, ...measured };
  }
  return best?.element ?? null;
}

export function entryFocus() {
  const root = scope();
  return start(root, candidates(root));
}

export function nextFocus(origin: Element | null, direction: Direction) {
  const root = scope();
  const available = candidates(root);
  if (!origin || origin === document.body || !root.contains(origin)) return start(root, available);
  const from = origin.getBoundingClientRect();
  const inside = available.filter(({ element }) => element !== origin && origin.contains(element));
  const entered = inside.length ? closest(origin, edge(from, direction), inside, direction) : null;
  if (entered) return entered;
  const area = landmark(origin);
  const outside = available.filter(
    ({ element }) => element !== origin && !origin.contains(element),
  );
  const target =
    closest(
      origin,
      from,
      outside.filter(({ element }) => landmark(element) === area),
      direction,
    ) ??
    closest(
      origin,
      from,
      outside.filter(({ element }) => landmark(element) !== area),
      direction,
    );
  return target ? enter(origin, target) : null;
}

export function focusElement(element: HTMLElement) {
  element.focus({ preventScroll: true, focusVisible: true });
  element.scrollIntoView({ block: "nearest", inline: "nearest" });
}
