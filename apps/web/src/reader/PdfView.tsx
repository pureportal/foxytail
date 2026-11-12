import { useEffect, useRef, useState } from "react";
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { bookFileUrl } from "@foxytail/features";
import { tapSide, type ContentsEntry, type EngineProps } from "./engine";
import { readerThemes } from "./themes";

GlobalWorkerOptions.workerSrc = worker;

const resources = import.meta.glob(
  [
    "/node_modules/pdfjs-dist/cmaps/*.bcmap",
    "/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}",
    "/node_modules/pdfjs-dist/wasm/*.wasm",
  ],
  { query: "?url&no-inline", import: "default", eager: true },
) as Record<string, string>;

const folders = { cMapUrl: "cmaps", standardFontDataUrl: "standard_fonts", wasmUrl: "wasm" };

class BundledResources {
  async fetch({ kind, filename }: { kind: keyof typeof folders; filename: string }) {
    const url = resources[`/node_modules/pdfjs-dist/${folders[kind]}/${filename}`];
    if (!url) throw new Error(`Missing PDF resource ${filename}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Missing PDF resource ${filename}`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

type Outline = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>;

async function outline(document: PDFDocumentProxy, items: Outline | null, depth = 0) {
  const entries: ContentsEntry[] = [];
  for (const item of items ?? []) {
    try {
      const destination =
        typeof item.dest === "string" ? await document.getDestination(item.dest) : item.dest;
      const reference = destination?.[0];
      const page =
        typeof reference === "number"
          ? reference
          : reference
            ? await document.getPageIndex(reference)
            : null;
      if (page !== null)
        entries.push({ label: item.title || "Untitled", target: String(page + 1), depth });
    } catch {
      entries.push({ label: item.title || "Untitled", target: "", depth });
    }
    entries.push(...(await outline(document, item.items, depth + 1)));
  }
  return entries.filter((entry) => entry.target);
}

export function PdfView(props: EngineProps) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(() => Math.max(1, Number(props.locator) || 1));
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { preferences } = props;
  useEffect(() => {
    const controller = new AbortController();
    let task: ReturnType<typeof getDocument> | null = null;
    const { api, book, file } = latest.current;
    void (async () => {
      const blob = await api.binary(bookFileUrl(book.id, file.id), controller.signal);
      if (controller.signal.aborted) return;
      task = getDocument({
        data: new Uint8Array(await blob.arrayBuffer()),
        useWorkerFetch: false,
        BinaryDataFactory: BundledResources,
        cMapUrl: "cmaps/",
        standardFontDataUrl: "standard_fonts/",
        wasmUrl: "wasm/",
      });
      const loaded = await task.promise;
      if (controller.signal.aborted) return;
      setPdf(loaded);
      setPage((current) =>
        latest.current.locator === null
          ? Math.round(latest.current.fraction * (loaded.numPages - 1)) + 1
          : Math.min(current, loaded.numPages),
      );
      latest.current.onContents(await outline(loaded, await loaded.getOutline()));
    })().catch(() => {
      if (!controller.signal.aborted) latest.current.onError("This PDF could not be opened.");
    });
    return () => {
      controller.abort();
      void task?.destroy();
    };
  }, []);
  useEffect(() => {
    const element = stage.current!;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry!.contentRect.width, height: entry!.contentRect.height }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!pdf) return;
    const total = pdf.numPages;
    const move = (delta: number) =>
      setPage((current) => Math.min(total, Math.max(1, current + delta)));
    latest.current.onReady({
      turn: (side) => move(side === "right" ? 1 : -1),
      step: (delta) => move(delta),
      seek: (fraction) => setPage(Math.round(fraction * (total - 1)) + 1),
      open: (target) => setPage(Math.min(total, Math.max(1, Number(target) || 1))),
    });
  }, [pdf]);
  useEffect(() => {
    if (!pdf || !size.width || !size.height) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    void (async () => {
      const current = await pdf.getPage(page);
      if (cancelled) return;
      const natural = current.getViewport({ scale: 1 });
      const fit =
        preferences.fit === "width"
          ? (size.width - 32) / natural.width
          : Math.min((size.width - 32) / natural.width, (size.height - 32) / natural.height);
      const scale = Math.max(0.2, fit * preferences.zoom);
      const viewport = current.getViewport({ scale: scale * devicePixelRatio });
      const target = canvas.current!;
      target.width = Math.floor(viewport.width);
      target.height = Math.floor(viewport.height);
      target.style.width = `${Math.floor(viewport.width / devicePixelRatio)}px`;
      target.style.height = `${Math.floor(viewport.height / devicePixelRatio)}px`;
      task = current.render({ canvas: target, viewport });
      await task.promise;
      stage.current?.scrollTo({ top: 0 });
    })().catch(() => undefined);
    const total = pdf.numPages;
    latest.current.onLocation({
      fraction: total > 1 ? (page - 1) / (total - 1) : 1,
      locator: String(page),
      position: `Page ${page} of ${total}`,
      chapter: null,
      atEnd: page >= total,
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, page, size, preferences.fit, preferences.zoom]);
  return (
    <div
      ref={stage}
      className="reader-pdf"
      data-inverted={readerThemes[preferences.theme].dark || undefined}
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const side = tapSide(event.clientX - rect.left, rect.width);
        if (side === "center") latest.current.onCenterTap();
        else
          setPage((current) =>
            Math.min(pdf?.numPages ?? 1, Math.max(1, current + (side === "right" ? 1 : -1))),
          );
      }}
    >
      <canvas ref={canvas} aria-label={`Page ${page}`} role="img" />
    </div>
  );
}
