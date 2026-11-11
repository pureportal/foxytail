import { useEffect, useRef } from "react";
import "foliate-js/view.js";
import type { FoliateLocation, FoliateTocItem, View } from "foliate-js/view.js";
import { bookFileUrl } from "@foxytail/features";
import { tapSide, type ContentsEntry, type EngineProps, type ReaderSelection } from "./engine";
import type { ReaderPreferences } from "./preferences";
import { readerThemes } from "./themes";

const families = {
  serif: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
  sans: 'Inter, "Segoe UI", system-ui, sans-serif',
};

const layouts = {
  narrow: { gap: "4%", width: 960 },
  normal: { gap: "7%", width: 720 },
  wide: { gap: "12%", width: 600 },
};

function css(preferences: ReaderPreferences) {
  const theme = readerThemes[preferences.theme];
  const font =
    preferences.font === "publisher"
      ? ""
      : `body, body *:not(pre):not(code) { font-family: ${families[preferences.font]} !important; }`;
  return `
    @namespace epub "http://www.idpf.org/2007/ops";
    html { --theme-bg-color: ${theme.background}; color-scheme: ${theme.dark ? "dark" : "light"}; background: ${theme.background} !important; color: ${theme.color} !important; font-size: ${preferences.size}% !important; }
    body { background: transparent !important; color: inherit !important; }
    body *:not(img):not(svg):not(video) { color: inherit !important; background-color: transparent !important; border-color: color-mix(in srgb, currentColor 25%, transparent) !important; }
    a:link, a:visited { color: ${theme.link} !important; }
    p, li, blockquote, dd { line-height: ${preferences.spacing} !important; text-align: ${preferences.justify ? "justify" : "start"}; hyphens: auto; widows: 2; orphans: 2; }
    [align="left"] { text-align: left; } [align="right"] { text-align: right; } [align="center"] { text-align: center; }
    pre { white-space: pre-wrap !important; }
    img, svg { max-width: 100%; height: auto; }
    ${theme.dark ? "img { filter: brightness(0.88); }" : ""}
    aside[epub|type~="footnote"], aside[epub|type~="endnote"], aside[epub|type~="rearnote"] { display: none; }
    ${font}
  `;
}

function contents(items: FoliateTocItem[] | undefined, depth = 0): ContentsEntry[] {
  return (items ?? []).flatMap((item) => [
    ...(item.href ? [{ label: item.label?.trim() || "Untitled", target: item.href, depth }] : []),
    ...contents(item.subitems, depth + 1),
  ]);
}

function decode(bytes: ArrayBuffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function fictionBook(text: string, title: string) {
  const escape = (value: string) =>
    value.replace(
      /[&<>]/g,
      (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]!,
    );
  const normalized = text.replace(/\r\n?/g, "\n").replace(/^﻿/, "");
  const blocks = /\n\s*\n/.test(normalized) ? normalized.split(/\n\s*\n/) : normalized.split("\n");
  const paragraphs = blocks.map((block) => block.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
  const sections: string[] = [];
  for (let start = 0; start < paragraphs.length; start += 150)
    sections.push(
      `<section>${paragraphs
        .slice(start, start + 150)
        .map((paragraph) => `<p>${escape(paragraph)}</p>`)
        .join("")}</section>`,
    );
  return `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>${escape(title)}</book-title></title-info></description><body>${sections.join("")}</body></FictionBook>`;
}

function selected(doc: Document): ReaderSelection | null {
  const selection = doc.getSelection();
  const text = selection?.toString().replace(/\s+/g, " ").trim() ?? "";
  if (!selection || selection.isCollapsed || !text || text.length > 3000) return null;
  const range = selection.getRangeAt(0);
  const frame = doc.defaultView?.frameElement?.getBoundingClientRect();
  const bounds = range.getBoundingClientRect();
  if (!frame) return null;
  const start =
    range.startContainer instanceof doc.defaultView!.Element
      ? range.startContainer
      : range.startContainer.parentElement;
  const block = start?.closest("p, li, blockquote, dd, dt, td, h1, h2, h3, h4, h5, h6, div");
  return {
    text,
    context: (block?.textContent ?? text).replace(/\s+/g, " ").trim().slice(0, 3000),
    left: frame.left + bounds.left + bounds.width / 2,
    top: frame.top + bounds.top,
    bottom: frame.top + bounds.bottom,
  };
}

function applyLayout(view: View, preferences: ReaderPreferences) {
  const layout = layouts[preferences.margins];
  view.renderer.setAttribute("flow", preferences.flow);
  view.renderer.setAttribute("gap", layout.gap);
  view.renderer.setAttribute("margin", "56px");
  view.renderer.setAttribute("max-inline-size", `${layout.width}px`);
  view.renderer.setAttribute("max-column-count", "2");
  view.renderer.setStyles?.(css(preferences));
}

export function EpubView(props: EngineProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<View | null>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const element = document.createElement("foliate-view") as View;
    const controller = new AbortController();
    view.current = element;
    host.current!.append(element);
    const { api, book, file } = latest.current;
    void (async () => {
      const blob = await api.binary(bookFileUrl(book.id, file.id), controller.signal);
      const source =
        file.format === "txt"
          ? new File([fictionBook(decode(await blob.arrayBuffer()), book.title)], "book.fb2", {
              type: "application/x-fictionbook+xml",
            })
          : new File([blob], `book.${file.format === "fbz" ? "fb2.zip" : file.format}`, {
              type: blob.type,
            });
      if (controller.signal.aborted) return;
      await element.open(source);
      if (controller.signal.aborted) return;
      element.addEventListener("relocate", (event) => {
        const detail = (event as CustomEvent<FoliateLocation>).detail;
        const fraction = Math.min(1, Math.max(0, detail.fraction ?? 0));
        const page = detail.pageItem?.label;
        const location = detail.location;
        const minutes = Math.round(detail.time?.section ?? 0);
        latest.current.onLocation({
          fraction,
          locator: detail.cfi,
          position: page
            ? `Page ${page}`
            : minutes > 0
              ? `${minutes} min left in chapter`
              : "End of chapter",
          chapter: detail.tocItem?.label?.trim() || null,
          atEnd: fraction > 0.995 || Boolean(location && location.next >= location.total),
        });
      });
      element.addEventListener("load", (event) => {
        const doc = (event as CustomEvent<{ doc: Document }>).detail.doc;
        doc.addEventListener("keydown", (key) => latest.current.onKey(key));
        let pending: number | undefined;
        doc.addEventListener("selectionchange", () => {
          window.clearTimeout(pending);
          pending = window.setTimeout(() => latest.current.onSelection(selected(doc)), 300);
        });
        doc.addEventListener("click", (click) => {
          const target = click.target as Element | null;
          if (target?.closest("a[href]") || !doc.getSelection()?.isCollapsed) return;
          const frame = doc.defaultView?.frameElement?.getBoundingClientRect();
          const stage = host.current?.getBoundingClientRect();
          if (!frame || !stage) return;
          const side = tapSide(frame.left + click.clientX - stage.left, stage.width);
          if (side === "center") latest.current.onCenterTap();
          else void (side === "left" ? element.goLeft() : element.goRight());
        });
      });
      applyLayout(element, latest.current.preferences);
      latest.current.onContents(contents(element.book.toc));
      const cfi = latest.current.locator?.startsWith("epubcfi(")
        ? latest.current.locator
        : undefined;
      await element.init({
        lastLocation: cfi,
        showTextStart: !cfi && latest.current.fraction === 0,
      });
      if (!cfi && latest.current.fraction > 0) await element.goToFraction(latest.current.fraction);
      latest.current.onReady({
        turn: (side) => void (side === "left" ? element.goLeft() : element.goRight()),
        step: (delta) => void (delta > 0 ? element.next() : element.prev()),
        seek: (fraction) => void element.goToFraction(fraction),
        open: (target) => void element.goTo(target),
      });
    })().catch((error: unknown) => {
      if (!controller.signal.aborted)
        latest.current.onError(
          error instanceof Error && error.name === "UnsupportedTypeError"
            ? "This book format can't be opened here."
            : "This book could not be opened.",
        );
    });
    return () => {
      controller.abort();
      element.close();
      element.remove();
      view.current = null;
    };
  }, []);
  useEffect(() => {
    if (view.current?.renderer) applyLayout(view.current, props.preferences);
  }, [props.preferences]);
  return <div ref={host} className="reader-flow" />;
}
