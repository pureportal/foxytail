import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Api } from "@foxytail/sdk";
import type { DiscoverItem } from "@foxytail/contracts";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon } from "./Icon";

export function DiscoverSpotlight({
  api,
  items,
  open,
}: {
  api: Api;
  items: DiscoverItem[];
  open: (item: DiscoverItem) => void;
}) {
  const slides = items.filter((item) => item.backdrop).slice(0, 5);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const count = slides.length;
  useEffect(() => {
    if (paused || reduced || count < 2) return;
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % count), 8000);
    return () => window.clearInterval(timer);
  }, [paused, reduced, count]);
  const item = slides[index % Math.max(count, 1)];
  if (!item) return null;
  return (
    <section
      className="discover-spotlight"
      aria-label="Spotlight"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <AnimatePresence initial={false}>
        <motion.div
          key={item.id}
          className="discover-spotlight-slide"
          initial={{ opacity: 0, scale: 1.04 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        >
          <DiscoverImageView
            api={api}
            file={item.backdrop}
            size="w1280"
            className="discover-spotlight-backdrop"
          />
        </motion.div>
      </AnimatePresence>
      <motion.div
        key={`copy:${item.id}`}
        className="discover-spotlight-copy"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <h2>{item.title}</h2>
        <p className="discover-spotlight-meta">
          {item.in_library && (
            <span className="discover-spotlight-owned">
              <Icon name="check" />
              In library
            </span>
          )}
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
      </motion.div>
      {count > 1 && (
        <div className="discover-spotlight-dots">
          {slides.map((slide, position) => (
            <button
              key={slide.id}
              type="button"
              aria-label={`Spotlight ${position + 1} of ${count}`}
              aria-pressed={position === index % count}
              onClick={() => setIndex(position)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
