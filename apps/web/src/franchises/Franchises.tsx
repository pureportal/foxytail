import { useCallback, useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { FranchiseDetail, FranchiseSummary, Identity } from "@foxytail/contracts";
import {
  franchiseContinues,
  franchiseCountLabel,
  franchiseProgress,
  franchisesWith,
  loadFranchise,
  loadFranchises,
  type DiscoverTarget,
  type FranchiseMedia,
  type TitleTarget,
} from "@foxytail/features";
import { MoreButton, useContextMenu, type MenuAction } from "../ContextMenu";
import { DiscoverImageView } from "../DiscoverPoster";
import { useRequestedTitles } from "../discover/useDiscoverActions";
import { Icon } from "../Icon";
import { TabIndicator } from "../TabIndicator";
import { MediaGridSkeleton } from "../MediaGridSkeleton";
import { PageSpinner } from "../Spinner";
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
  onPlay,
}: {
  api: Api;
  franchise: FranchiseSummary;
  disabled: boolean;
  onOpen: () => void;
  onPlay: () => void;
}) {
  const context = useContextMenu(`${franchise.name} actions`, () => {
    const actions: (MenuAction | false)[] = [
      franchiseContinues(franchise) && {
        label: franchise.started ? "Continue" : "Play",
        icon: "play",
        onSelect: onPlay,
      },
      { label: "Details", icon: "info", onSelect: onOpen },
    ];
    return actions.filter((action) => action !== false);
  });
  return (
    <li className="franchise-card" data-media-id={franchise.id}>
      <button type="button" disabled={disabled} onClick={onOpen} {...context.triggerProps}>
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
      <MoreButton label={`More for ${franchise.name}`} onOpen={context.openFrom} />
      {context.menu}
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
  playTitle,
  playFranchise,
  openDiscovered,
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
  playTitle: (target: TitleTarget) => Promise<void>;
  playFranchise: (id: string) => void;
  openDiscovered: (target: DiscoverTarget) => void;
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
  const requested = useRequestedTitles();
  useEffect(() => {
    void reload(selected);
  }, [reload, selected, requested]);
  const relevant = list ? franchisesWith(list, media) : null;
  const inProgress = (relevant ?? []).filter(
    (franchise) => franchise.started && franchise.watchedCount < franchise.partCount,
  );
  const shown = view === "progress" ? inProgress : (relevant ?? []);
  return (
    <section className="media-catalog franchises" aria-label="Franchises" aria-busy={busy}>
      {selected ? (
        detail?.franchise.id === selected ? (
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
            playTitle={playTitle}
            openDiscovered={openDiscovered}
            onRequested={() => void reload(selected)}
          />
        ) : (
          busy && <PageSpinner label="Loading franchise" />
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
                  onPlay={() => playFranchise(franchise.id)}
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
