import type { FranchiseMedia } from "@foxytail/features";
import { TabIndicator } from "../TabIndicator";

const labels: Record<FranchiseMedia, string> = { movies: "Movies", series: "Series" };

export function LibraryViewTabs({
  media,
  franchises,
  onLibrary,
  onFranchises,
}: {
  media: FranchiseMedia;
  franchises: boolean;
  onLibrary: () => void;
  onFranchises: () => void;
}) {
  return (
    <nav className="view-tabs library-view-tabs" aria-label={`${labels[media]} views`}>
      <TabIndicator />
      <button aria-current={franchises ? undefined : "page"} onClick={onLibrary}>
        Library
      </button>
      <button aria-current={franchises ? "page" : undefined} onClick={onFranchises}>
        Franchises
      </button>
    </nav>
  );
}
