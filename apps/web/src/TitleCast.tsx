import { useEffect, useId, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { TitleDetails } from "@foxytail/contracts";
import type { RelatedTitleFilter } from "@foxytail/features";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon } from "./Icon";
import "./title-cast.css";

export function TitleCast({
  api,
  details,
  onBrowse,
}: {
  api: Api;
  details?: TitleDetails | null;
  onBrowse: (filter: RelatedTitleFilter) => void;
}) {
  const id = useId();
  const rail = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ before: false, after: false });
  const cast = details?.cast;
  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    const measure = () => {
      const next = {
        before: element.scrollLeft > 1,
        after: element.scrollLeft + element.clientWidth < element.scrollWidth - 1,
      };
      setEdges((current) =>
        current.before === next.before && current.after === next.after ? current : next,
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    element.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, [cast]);
  if (!cast?.length) return null;
  const scroll = (direction: number) => {
    const element = rail.current;
    if (!element) return;
    const reduced =
      document.documentElement.dataset.motion === "reduced" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollBy({
      left: direction * element.clientWidth * 0.8,
      behavior: reduced ? "instant" : "smooth",
    });
  };
  return (
    <section className="title-section" aria-labelledby={`${id}-heading`}>
      <div className="title-section-heading">
        <h2 id={`${id}-heading`}>Cast</h2>
        {(edges.before || edges.after) && (
          <div className="title-cast-controls">
            <button
              type="button"
              aria-label="Previous cast"
              aria-controls={id}
              disabled={!edges.before}
              onClick={() => scroll(-1)}
            >
              <Icon name="chevronLeft" />
            </button>
            <button
              type="button"
              aria-label="Next cast"
              aria-controls={id}
              disabled={!edges.after}
              onClick={() => scroll(1)}
            >
              <Icon name="chevronRight" />
            </button>
          </div>
        )}
      </div>
      <ul ref={rail} id={id} className="title-cast">
        {cast.map((person, index) => (
          <li key={`${person.name}:${index}`} className="title-person">
            <button
              type="button"
              className="title-person-link"
              onClick={() => onBrowse({ field: "cast", value: person.name })}
            >
              <span className="title-person-photo">
                <span aria-hidden="true">
                  {person.name
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((part) => part[0]!.toUpperCase())
                    .join("")}
                </span>
                {person.profile && (
                  <DiscoverImageView
                    api={api}
                    file={person.profile}
                    size="w185"
                    className="title-person-image"
                  />
                )}
              </span>
              <span className="title-person-copy">
                <span className="title-person-name">{person.name}</span>
                {person.role && <span className="title-person-role">{person.role}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
