export function MediaGridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <ul className="media-grid media-skeleton" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="media-poster">
          <span className="media-poster-art" />
          <span className="media-skeleton-line" />
          <span className="media-skeleton-line" />
        </li>
      ))}
    </ul>
  );
}
