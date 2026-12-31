import { LoadFailed } from "./LoadFailed";
import { useFailedLoad } from "./LoadRetry";
import "./media-catalog.css";

export function MediaGridSkeleton({
  count = 12,
  square = false,
}: {
  count?: number;
  square?: boolean;
}) {
  const retry = useFailedLoad();
  if (retry) return <LoadFailed retry={retry} />;
  return (
    <ul className="media-grid media-skeleton" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="media-poster" data-square={square || undefined}>
          <span className="media-skeleton-art skeleton" />
          <span className="media-skeleton-line skeleton" />
          <span className="media-skeleton-line skeleton" />
        </li>
      ))}
    </ul>
  );
}
