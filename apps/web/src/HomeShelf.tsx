import type { ReactNode } from "react";
import { Icon } from "./Icon";

export function HomeShelf({
  id,
  title,
  onAll,
  children,
}: {
  id: string;
  title: string;
  onAll: () => void;
  children: ReactNode;
}) {
  const heading = `shelf-${id}`;
  return (
    <section className="home-shelf" aria-labelledby={heading}>
      <div className="section-heading">
        <h2 id={heading}>{title}</h2>
        <button
          type="button"
          className="home-shelf-more button-with-icon"
          aria-label={`See all: ${title}`}
          onClick={onAll}
        >
          See all
          <Icon name="chevronRight" />
        </button>
      </div>
      <ul className="media-grid home-shelf-items" aria-labelledby={heading}>
        {children}
      </ul>
    </section>
  );
}
