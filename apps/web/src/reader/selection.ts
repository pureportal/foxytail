import type { ReaderSelection } from "./engine";

const highlightName = "foxytail-selection";
const blockSelector = "p, li, blockquote, dd, dt, td, h1, h2, h3, h4, h5, h6, div";
const longPress = 450;
const textLimit = 3000;

type Point = { node: Text; offset: number };

export type SelectionController = {
  clear: () => void;
  consumeClick: () => boolean;
  dispose: () => void;
};

function caret(doc: Document, x: number, y: number): Point | null {
  const position = doc.caretPositionFromPoint?.(x, y);
  const node = position ? position.offsetNode : doc.caretRangeFromPoint?.(x, y)?.startContainer;
  const offset = position ? position.offset : (doc.caretRangeFromPoint?.(x, y)?.startOffset ?? 0);
  return node && node.nodeType === Node.TEXT_NODE ? { node: node as Text, offset } : null;
}

function wordAt(doc: Document, point: Point): Range | null {
  const text = point.node.data;
  const segmenter = new Intl.Segmenter(doc.documentElement.lang || undefined, {
    granularity: "word",
  });
  for (const segment of segmenter.segment(text)) {
    const end = segment.index + segment.segment.length;
    if (point.offset >= segment.index && point.offset <= end && segment.isWordLike) {
      const range = doc.createRange();
      range.setStart(point.node, segment.index);
      range.setEnd(point.node, end);
      return range;
    }
  }
  return null;
}

function span(doc: Document, from: Point, to: Point) {
  const range = doc.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(from.node, from.offset);
  if (range.comparePoint(to.node, to.offset) < 0) {
    range.setStart(to.node, to.offset);
    range.setEnd(from.node, from.offset);
  } else range.setEnd(to.node, to.offset);
  return range;
}

function snapToWords(doc: Document, range: Range) {
  const start = range.startContainer;
  const end = range.endContainer;
  if (start.nodeType === Node.TEXT_NODE) {
    const word = wordAt(doc, { node: start as Text, offset: range.startOffset });
    if (word && word.startOffset < range.startOffset) range.setStart(start, word.startOffset);
  }
  if (end.nodeType === Node.TEXT_NODE && range.endOffset > 0) {
    const word = wordAt(doc, { node: end as Text, offset: range.endOffset - 1 });
    if (word && word.endOffset > range.endOffset) range.setEnd(end, word.endOffset);
  }
}

function describe(doc: Document, range: Range, point?: { x: number; y: number }) {
  const text = range.toString().replace(/\s+/g, " ").trim();
  const frame = doc.defaultView?.frameElement?.getBoundingClientRect();
  if (!text || text.length > textLimit || !frame) return null;
  const bounds = range.getBoundingClientRect();
  const start =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement;
  const block = start?.closest(blockSelector);
  const context = (block?.textContent ?? text).replace(/\s+/g, " ").trim().slice(0, textLimit);
  const selection: ReaderSelection = {
    text,
    context,
    left: frame.left + (point ? point.x : bounds.left + bounds.width / 2),
    top: frame.top + (point ? point.y : bounds.top),
    bottom: frame.top + (point ? point.y : bounds.bottom),
  };
  return selection;
}

export function attachSelection(
  doc: Document,
  onChange: (selection: ReaderSelection | null) => void,
): SelectionController {
  const view = doc.defaultView as (Window & typeof globalThis) | null;
  const style = doc.createElement("style");
  style.textContent = `html, body, body * { -webkit-user-select: none !important; user-select: none !important; -webkit-touch-callout: none !important; } ::highlight(${highlightName}) { background-color: color-mix(in srgb, #f97316 38%, transparent); color: inherit; }`;
  (doc.head ?? doc.documentElement).append(style);
  const registry = view?.CSS?.highlights;
  let range: Range | null = null;
  let anchor: Point | null = null;
  let origin: { x: number; y: number } | null = null;
  let dragging = false;
  let touching = false;
  let swallowClick = false;
  let timer: number | undefined;
  const paint = () => {
    if (!registry || !view) return;
    if (range && !range.collapsed) registry.set(highlightName, new view.Highlight(range));
    else registry.delete(highlightName);
  };
  const clear = () => {
    const had = range !== null;
    range = null;
    anchor = null;
    paint();
    if (had) onChange(null);
  };
  const finish = (point?: { x: number; y: number }) => {
    if (!range || range.collapsed) return clear();
    snapToWords(doc, range);
    paint();
    const described = describe(doc, range, point);
    if (!described) return clear();
    swallowClick = true;
    onChange(described);
  };
  const extend = (x: number, y: number) => {
    const point = caret(doc, x, y);
    if (!anchor || !point) return;
    range = span(doc, anchor, point);
    paint();
  };
  const selectWord = (x: number, y: number) => {
    const point = caret(doc, x, y);
    const word = point && wordAt(doc, point);
    if (!point || !word) return false;
    anchor = { node: word.startContainer as Text, offset: word.startOffset };
    range = word;
    paint();
    return true;
  };
  const inside = (x: number, y: number) => {
    if (!range) return false;
    return Array.from(range.getClientRects()).some(
      (rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
    );
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    if (range && inside(event.clientX, event.clientY)) return;
    clear();
    anchor = caret(doc, event.clientX, event.clientY);
    origin = { x: event.clientX, y: event.clientY };
    dragging = false;
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || !(event.buttons & 1) || !origin || !anchor) return;
    if (!dragging && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 5) return;
    dragging = true;
    extend(event.clientX, event.clientY);
  };
  const onPointerUp = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    origin = null;
    if (dragging) {
      dragging = false;
      finish();
    }
  };
  const onDoubleClick = (event: MouseEvent) => {
    if (selectWord(event.clientX, event.clientY)) finish();
  };
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    if (range && inside(event.clientX, event.clientY)) {
      const described = describe(doc, range, { x: event.clientX, y: event.clientY });
      if (described) onChange(described);
      return;
    }
    if (selectWord(event.clientX, event.clientY)) finish({ x: event.clientX, y: event.clientY });
  };
  const onTouchStart = (event: TouchEvent) => {
    window.clearTimeout(timer);
    if (event.touches.length !== 1) return;
    const touch = event.touches[0]!;
    origin = { x: touch.clientX, y: touch.clientY };
    timer = window.setTimeout(() => {
      if (!origin || !selectWord(origin.x, origin.y)) return;
      touching = true;
      navigator.vibrate?.(10);
    }, longPress);
  };
  const onTouchMove = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!touch) return;
    if (touching) {
      event.preventDefault();
      event.stopPropagation();
      extend(touch.clientX, touch.clientY);
      return;
    }
    if (origin && Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) > 8) {
      window.clearTimeout(timer);
      origin = null;
    }
  };
  const onTouchEnd = (event: TouchEvent) => {
    window.clearTimeout(timer);
    origin = null;
    if (!touching) return;
    touching = false;
    event.preventDefault();
    event.stopPropagation();
    finish();
  };
  const options = { capture: true, passive: false } as const;
  view?.addEventListener("touchstart", onTouchStart, options);
  view?.addEventListener("touchmove", onTouchMove, options);
  view?.addEventListener("touchend", onTouchEnd, options);
  view?.addEventListener("touchcancel", onTouchEnd, options);
  doc.addEventListener("pointerdown", onPointerDown);
  doc.addEventListener("pointermove", onPointerMove);
  doc.addEventListener("pointerup", onPointerUp);
  doc.addEventListener("dblclick", onDoubleClick);
  doc.addEventListener("contextmenu", onContextMenu);
  return {
    clear,
    consumeClick: () => {
      const swallowed = swallowClick;
      swallowClick = false;
      if (!swallowed && range) {
        clear();
        return true;
      }
      return swallowed;
    },
    dispose: () => {
      window.clearTimeout(timer);
      registry?.delete(highlightName);
      view?.removeEventListener("touchstart", onTouchStart, options);
      view?.removeEventListener("touchmove", onTouchMove, options);
      view?.removeEventListener("touchend", onTouchEnd, options);
      view?.removeEventListener("touchcancel", onTouchEnd, options);
    },
  };
}
