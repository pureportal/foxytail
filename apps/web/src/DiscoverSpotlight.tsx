import { useEffect, useRef, useState } from "react";
import { AnimatePresence, useReducedMotion, type PanInfo, type Variants } from "motion/react";
import * as m from "motion/react-m";
import type { Api } from "@foxytail/sdk";
import type { DiscoverItem } from "@foxytail/contracts";
import { loadDiscoverImage, type DiscoverKind } from "@foxytail/features";
import { useContextMenu, type MenuAction } from "./ContextMenu";
import { Icon } from "./Icon";

type Slide = { item: DiscoverItem; art: string };

const ease = [0.22, 1, 0.36, 1] as const;
const swipeDistance = 60;
const autoplayDelay = 8000;

const backdropMotion: Variants = {
  enter: { scale: 1.04 },
  center: { scale: 1, transition: { duration: 0.9, ease } },
};
const copyMotion: Variants = {
  enter: { opacity: 0, y: 12 },
  center: { opacity: 1, y: 0, transition: { duration: 0.5, delay: 0.08, ease } },
};

function spotlightSlides(items: DiscoverItem[]): { slides: Slide[]; covers: boolean } {
  const backdrops = items.flatMap((item) => (item.backdrop ? [{ item, art: item.backdrop }] : []));
  if (backdrops.length) return { slides: backdrops.slice(0, 5), covers: false };
  const covers = items.flatMap((item) => (item.poster ? [{ item, art: item.poster }] : []));
  return { slides: covers.slice(0, 5), covers: true };
}

export function DiscoverSpotlight({
  api,
  kind,
  items,
  open,
  actions,
}: {
  api: Api;
  kind: DiscoverKind;
  items: DiscoverItem[];
  open: (item: DiscoverItem) => void;
  actions: (item: DiscoverItem) => MenuAction[];
}) {
  const { slides, covers } = spotlightSlides(items);
  const size = covers ? "w500" : "w1280";
  const [view, setView] = useState({ index: 0, direction: 1 });
  const [paused, setPaused] = useState(false);
  const [backdrops, setBackdrops] = useState<ReadonlyMap<string, string>>(new Map());
  const requested = useRef(new Set<string>());
  const dragged = useRef(false);
  const reduced = useReducedMotion() ?? false;
  const count = slides.length;
  const index = view.index % Math.max(count, 1);
  const slide = slides[index];
  const context = useContextMenu(slide ? `${slide.item.title} actions` : "", () =>
    slide ? actions(slide.item) : [],
  );
  const held = paused || context.menu !== null;
  useEffect(() => {
    if (held || reduced || count < 2) return;
    const timer = window.setTimeout(
      () => setView((current) => ({ index: (current.index + 1) % count, direction: 1 })),
      autoplayDelay,
    );
    return () => window.clearTimeout(timer);
  }, [held, reduced, count, view]);
  useEffect(() => {
    for (const offset of [0, 1, -1]) {
      const file = slides[(index + offset + count) % count]?.art;
      if (!file || requested.current.has(file)) continue;
      requested.current.add(file);
      void loadDiscoverImage(api, size, file)
        .then((source) => setBackdrops((current) => new Map(current).set(file, source)))
        .catch(() => requested.current.delete(file));
    }
  }, [api, index, count, slides, size]);
  if (!slide) return null;
  const item = slide.item;
  const show = (target: number, direction: number) =>
    setView({ index: (target + count) % count, direction });
  const step = (direction: number) => show(index + direction, direction);
  const settle = (_: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) => {
    const swipe = info.offset.x + info.velocity.x * 0.2;
    if (Math.abs(swipe) >= swipeDistance) step(swipe < 0 ? 1 : -1);
  };
  const travel = reduced ? 0 : 160;
  const slideMotion: Variants = {
    enter: (direction: number) => ({ opacity: 0, x: direction * travel }),
    center: { opacity: 1, x: 0, transition: { duration: 0.6, ease } },
    exit: (direction: number) => ({
      opacity: 0,
      x: direction * -travel,
      transition: { duration: 0.45, ease },
    }),
  };
  const backdrop = backdrops.get(slide.art);
  return (
    <section
      className="discover-spotlight"
      data-covers={covers || undefined}
      data-shape={covers && kind === "music" ? "square" : undefined}
      aria-roledescription="carousel"
      aria-label="Spotlight"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onKeyDown={(event) => {
        if (count < 2 || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
        event.preventDefault();
        step(event.key === "ArrowRight" ? 1 : -1);
      }}
    >
      <AnimatePresence initial={false} custom={view.direction}>
        <m.div
          key={item.id}
          className={count > 1 ? "discover-spotlight-slide swipeable" : "discover-spotlight-slide"}
          role="group"
          aria-roledescription="slide"
          aria-label={`${index + 1} of ${count}`}
          custom={view.direction}
          variants={slideMotion}
          initial="enter"
          animate="center"
          exit="exit"
          drag={count > 1 ? "x" : false}
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.35}
          onDrag={(_, info) => {
            if (Math.abs(info.offset.x) > 10) dragged.current = true;
          }}
          onDragEnd={settle}
          {...context.pressProps}
          onPointerDownCapture={() => {
            dragged.current = false;
          }}
          onClickCapture={(event) => {
            context.pressProps.onClickCapture(event);
            if (!dragged.current) return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <m.span
            className="discover-spotlight-backdrop"
            variants={backdropMotion}
            aria-hidden="true"
          >
            {backdrop && <img src={backdrop} alt="" decoding="async" draggable={false} />}
          </m.span>
          {covers && (
            <m.span className="discover-spotlight-cover" variants={copyMotion} aria-hidden="true">
              {backdrop && <img src={backdrop} alt="" decoding="async" draggable={false} />}
            </m.span>
          )}
          <m.div className="discover-spotlight-copy" variants={copyMotion}>
            <h2>{item.title}</h2>
            <p className="discover-spotlight-meta">
              {item.inLibrary && (
                <span className="discover-spotlight-owned">
                  <Icon name="check" />
                  In library
                </span>
              )}
              {item.creators[0] && <span>{item.creators[0]}</span>}
              {item.format && <span>{item.format}</span>}
              {item.year && <span>{item.year}</span>}
              {item.rating ? (
                <span aria-label={`Rated ${item.rating.toFixed(1)} of 10`}>
                  ★ {item.rating.toFixed(1)}
                </span>
              ) : null}
            </p>
            {item.overview && <p className="discover-spotlight-overview">{item.overview}</p>}
            <button type="button" className="primary button-with-icon" onClick={() => open(item)}>
              <Icon name="info" />
              Details
            </button>
          </m.div>
        </m.div>
      </AnimatePresence>
      {count > 1 && (
        <div className="discover-spotlight-controls">
          <button
            type="button"
            className="discover-spotlight-step"
            aria-label="Previous"
            onClick={() => step(-1)}
          >
            <Icon name="chevronLeft" />
          </button>
          <div className="discover-spotlight-dots">
            {slides.map((entry, position) => (
              <button
                key={entry.item.id}
                type="button"
                aria-label={entry.item.title}
                aria-pressed={position === index}
                onClick={() => show(position, position >= index ? 1 : -1)}
              />
            ))}
          </div>
          <button
            type="button"
            className="discover-spotlight-step"
            aria-label="Next"
            onClick={() => step(1)}
          >
            <Icon name="chevronRight" />
          </button>
        </div>
      )}
      {context.menu}
    </section>
  );
}
