import { useCallback, useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { FranchiseDetail, FranchiseSummary, Identity } from "@foxytail/contracts";
import {
  franchiseCountLabel,
  franchiseProgress,
  franchisesWith,
  loadFranchise,
  loadFranchises,
  type FranchiseMedia,
  type TitleTarget,
} from "@foxytail/features";
import { DiscoverImageView } from "../DiscoverPoster";
import { Icon } from "../Icon";
import { TabIndicator } from "../TabIndicator";
import { MediaGridSkeleton } from "../MediaGridSkeleton";
import { useCatalogFocus } from "../useCatalogFocus";
import { FranchisePage } from "./FranchisePage";
import { LibraryViewTabs } from "./LibraryViewTabs";
import type { ReturnTo } from "../routes";
import "./franchises.css";

type View = "all" | "progress";

export function FranchiseCard({
  api,
  franchise,
  disabled,
  onOpen,
}: {
  api: Api;
  franchise: FranchiseSummary;
  disabled: boolean;
  onOpen: () => void;
}) {
  return (
    <li className="franchise-card" data-media-id={franchise.id}>
      <button type="button" disabled={disabled} onClick={onOpen}>
        <span className="franchise-card-art" aria-hidden="true">
          <Icon name="franchises" />
          <DiscoverImageView api={api} file={franchise.backdrop ?? franchise.poster} size="w500" />
        </span>
        <strong>{franchise.name}</strong>
        <span className="franchise-progress">
          <span className="franchise-progress-track" aria-hidden="true">
            <span style={{ inlineSize: `${franchiseProgress(franchise)}%` }} />
          </span>
          <span>{franchiseCountLabel(franchise)}</span>
        </span>
      </button>
    </li>
  );
}

export function Franchises({
  api,
  identity,
  run,
  media,
  selected,
  onOpen,
  back,
  onLibrary,
  openTitle,
  playMovie,
  playSeries,
  openRequests,
  openSettings,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  media: FranchiseMedia;
  selected: string | null;
  onOpen: (id: string) => void;
  back: ReturnTo;
  onLibrary: () => void;
  openTitle: (target: TitleTarget) => void;
  playMovie: (id: string) => Promise<void>;
  playSeries: (id: string) => Promise<void>;
  openRequests: () => void;
  openSettings: () => void;
}) {
  const [list, setList] = useState<FranchiseSummary[] | null>(null);
  const [detail, setDetail] = useState<FranchiseDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>("all");
  const focus = useCatalogFocus(detail?.franchise.id);
  const reload = useCallback(
    (id: string | null) =>
      run(async () => {
        setBusy(true);
        try {
          if (id) setDetail(await loadFranchise(api, id));
          else {
            setDetail(null);
            setList(await loadFranchises(api));
          }
        } finally {
          setBusy(false);
        }
      }),
    [api, run],
  );
  useEffect(() => {
    void reload(selected);
  }, [reload, selected]);
  const relevant = list ? franchisesWith(list, media) : null;
  const inProgress = (relevant ?? []).filter(
    (franchise) => franchise.started && franchise.watchedCount < franchise.partCount,
  );
  const shown = view === "progress" ? inProgress : (relevant ?? []);
  return (
    <section className="media-catalog franchises" aria-label="Franchises" aria-busy={busy}>
      {selected ? (
        detail?.franchise.id === selected && (
          <FranchisePage
            api={api}
            identity={identity}
            detail={detail}
            heading={focus.heading}
            run={run}
            busy={busy}
            back={back}
            onOpenFranchise={onOpen}
            openTitle={openTitle}
            playMovie={playMovie}
            playSeries={playSeries}
            openRequests={openRequests}
            openSettings={openSettings}
            onRequested={() => void reload(selected)}
          />
        )
      ) : (
        <>
          <div className="page-heading">
            <h1>{media === "series" ? "Series" : "Movies"}</h1>
            <LibraryViewTabs
              media={media}
              franchises
              onLibrary={onLibrary}
              onFranchises={() => setView("all")}
            />
          </div>
          {inProgress.length > 0 && (
            <nav className="view-tabs franchise-filter" aria-label="Franchise views">
              <TabIndicator />
              <button
                aria-current={view === "all" ? "page" : undefined}
                onClick={() => setView("all")}
              >
                All
              </button>
              <button
                aria-current={view === "progress" ? "page" : undefined}
                onClick={() => setView("progress")}
              >
                In progress
              </button>
            </nav>
          )}
          {relevant === null ? (
            <MediaGridSkeleton count={6} />
          ) : shown.length ? (
            <ul className="franchise-grid" ref={focus.list} aria-label="Franchises">
              {shown.map((franchise) => (
                <FranchiseCard
                  key={franchise.id}
                  api={api}
                  franchise={franchise}
                  disabled={busy}
                  onOpen={() => onOpen(franchise.id)}
                />
              ))}
            </ul>
          ) : (
            <div className="empty-state">
              <Icon name="franchises" />
              <h2>No franchises yet</h2>
            </div>
          )}
        </>
      )}
    </section>
  );
}
