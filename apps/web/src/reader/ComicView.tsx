import { useEffect, useMemo, useRef, useState } from "react";
import { tapSide, type EngineProps } from "./engine";
import { PageImages, usePageImage } from "./pageImages";

function Page({
  images,
  page,
  onShape,
}: {
  images: PageImages;
  page: number;
  onShape?: (page: number, wide: boolean) => void;
}) {
  const { url, failed } = usePageImage(images, page);
  if (failed)
    return <div className="comic-page comic-page-missing">Page {page + 1} unavailable</div>;
  if (!url) return <div className="comic-page comic-page-loading" aria-hidden="true" />;
  return (
    <img
      className="comic-page"
      src={url}
      alt={`Page ${page + 1}`}
      draggable={false}
      onLoad={(event) =>
        onShape?.(page, event.currentTarget.naturalWidth > event.currentTarget.naturalHeight)
      }
    />
  );
}

function StripPage({
  images,
  page,
  onVisible,
}: {
  images: PageImages;
  page: number;
  onVisible: (page: number) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const { url } = usePageImage(images, page, near);
  useEffect(() => {
    const target = element.current!;
    const loader = new IntersectionObserver(([entry]) => entry!.isIntersecting && setNear(true), {
      rootMargin: "200% 0px",
    });
    const reader = new IntersectionObserver(([entry]) => entry!.isIntersecting && onVisible(page), {
      rootMargin: "-45% 0px -45% 0px",
    });
    loader.observe(target);
    reader.observe(target);
    return () => {
      loader.disconnect();
      reader.disconnect();
    };
  }, [page, onVisible]);
  return (
    <div ref={element} className="comic-strip-page" data-page={page}>
      {url ? (
        <img src={url} alt={`Page ${page + 1}`} draggable={false} />
      ) : (
        <div className="comic-page-loading" aria-hidden="true" />
      )}
    </div>
  );
}

export function ComicView(props: EngineProps) {
  const { api, book, file, preferences, direction } = props;
  const count = file.pages ?? 0;
  const images = useMemo(() => new PageImages(api, book.id, file.id), [api, book.id, file.id]);
  const stage = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [page, setPage] = useState(() =>
    Math.min(
      Math.max(
        0,
        props.locator === null
          ? Math.round(props.fraction * (count - 1))
          : Number(props.locator) || 0,
      ),
      Math.max(0, count - 1),
    ),
  );
  const [wide, setWide] = useState<Record<number, boolean>>({});
  const [landscape, setLandscape] = useState(false);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const strip = preferences.layout === "strip";
  const doubled =
    !strip &&
    (preferences.spread === "double" || (preferences.spread === "auto" && landscape)) &&
    preferences.fit === "screen";
  const spread =
    doubled && page > 0 && page + 1 < count && !wide[page] && !wide[page + 1]
      ? [page, page + 1]
      : [page];
  const visible = direction === "rtl" ? [...spread].reverse() : spread;
  useEffect(() => () => images.dispose(), [images]);
  useEffect(() => {
    if (count === 0) latest.current.onError("This comic has no pages.");
  }, [count]);
  useEffect(() => {
    const element = stage.current!;
    const observer = new ResizeObserver(([entry]) =>
      setLandscape(entry!.contentRect.width > entry!.contentRect.height * 1.15),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const forward = () =>
    setPage((current) => {
      const width = doubled && current > 0 && !wide[current] && !wide[current + 1] ? 2 : 1;
      return Math.min(count - 1, current + width);
    });
  const backward = () =>
    setPage((current) => {
      if (current <= 1) return 0;
      const width = doubled && current > 2 && !wide[current - 1] && !wide[current - 2] ? 2 : 1;
      return Math.max(0, current - width);
    });
  const turn = (side: "left" | "right") =>
    (side === "right") === (direction === "ltr") ? forward() : backward();
  const navigate = useRef({ forward, backward, turn });
  navigate.current = { forward, backward, turn };
  useEffect(() => {
    if (count === 0) return;
    latest.current.onContents(
      Array.from({ length: count }, (_, index) => ({
        label: `Page ${index + 1}`,
        target: String(index),
        depth: 0,
      })),
    );
    latest.current.onReady({
      turn: (side) => navigate.current.turn(side),
      step: (delta) => (delta > 0 ? navigate.current.forward() : navigate.current.backward()),
      seek: (fraction) => setPage(Math.round(fraction * (count - 1))),
      open: (target) => setPage(Math.min(count - 1, Math.max(0, Number(target) || 0))),
    });
  }, [count]);
  useEffect(() => {
    if (count === 0) return;
    const last = spread[spread.length - 1]!;
    latest.current.onLocation({
      fraction: count > 1 ? last / (count - 1) : 1,
      locator: String(page),
      position:
        spread.length > 1
          ? `Pages ${spread[0]! + 1}–${last + 1} of ${count}`
          : `Page ${page + 1} of ${count}`,
      chapter: null,
      atEnd: last >= count - 1,
    });
    if (!strip) {
      for (let next = last + 1; next <= Math.min(count - 1, last + 4); next++)
        void images.load(next).catch(() => undefined);
      if (page > 0) void images.load(page - 1).catch(() => undefined);
      stage.current?.scrollTo({ top: 0 });
    }
  }, [page, spread.length, count, strip]);
  useEffect(() => {
    if (!strip) return;
    stage.current?.querySelector(`[data-page="${page}"]`)?.scrollIntoView({ block: "start" });
  }, [strip]);
  const shape = (index: number, value: boolean) =>
    setWide((current) => (current[index] === value ? current : { ...current, [index]: value }));
  if (strip)
    return (
      <div ref={stage} className="reader-comic comic-strip" onClick={() => props.onCenterTap()}>
        {Array.from({ length: count }, (_, index) => (
          <StripPage key={index} images={images} page={index} onVisible={setPage} />
        ))}
      </div>
    );
  return (
    <div
      ref={stage}
      className="reader-comic"
      data-fit={preferences.fit}
      data-spread={spread.length > 1 || undefined}
      onPointerDown={(event) => {
        pointer.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const start = pointer.current;
        pointer.current = null;
        if (!start) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          turn(dx < 0 ? "right" : "left");
          return;
        }
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const side = tapSide(event.clientX - rect.left, rect.width);
        if (side === "center") props.onCenterTap();
        else turn(side);
      }}
    >
      <div className="comic-spread">
        {visible.map((index) => (
          <Page key={index} images={images} page={index} onShape={shape} />
        ))}
      </div>
    </div>
  );
}
