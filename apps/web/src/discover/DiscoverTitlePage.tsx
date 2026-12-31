import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { BookCategory, DiscoverItem, Identity } from "@foxytail/contracts";
import {
  canFollowDiscovered,
  discoverRequestOptions,
  DiscoverTitle,
  isProviderDiscoverKind,
  providerTitleFacts,
  type DiscoverKind,
  type TitleTarget,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { DiscoverFollow } from "../DiscoverFollow";
import { DiscoverImageView } from "../DiscoverPoster";
import { Icon } from "../Icon";
import { useFailedLoad } from "../LoadRetry";
import { HeroLayout } from "../MediaHero";
import { PageSpinner } from "../Spinner";
import { KeyCrew, TitleAbout, TitleFacts, TitleTagline, TrailerLink } from "../TitleDetails";
import { TitleCast } from "../TitleCast";
import { notify } from "../Toasts";
import type { DiscoverBrowsing } from "../DiscoverBrowse";
import type { ReturnTo } from "../routes";
import { useTheme } from "../theme/ThemeProvider";
import { DiscoverPlaceholder } from "./DiscoverCard";
import { DiscoverRequest } from "./DiscoverRequest";
import { DiscoverStrip } from "./DiscoverStrip";
import { rememberRequestAudio, rememberedDiscoverTarget } from "./discoverMemory";
import { discoverViewer } from "./discoverViewer";
import { requestedTitles } from "./useDiscoverActions";
import "./discover-title.css";

function DiscoverBackdrop({ api, item }: { api: Api; item: DiscoverItem }) {
  return (
    <DiscoverImageView
      api={api}
      file={item.backdrop ?? item.poster}
      size={item.backdrop ? "w1280" : "w342"}
      className={`discover-title-backdrop${item.backdrop ? "" : " discover-title-wash"}`}
    />
  );
}

function DiscoverCover({ api, kind, item }: { api: Api; kind: DiscoverKind; item: DiscoverItem }) {
  return (
    <span className="discover-title-cover" data-square={kind === "music" || undefined}>
      <span className="discover-card-missing" aria-hidden="true">
        <DiscoverPlaceholder kind={kind} item={item} />
      </span>
      <DiscoverImageView api={api} file={item.poster} size="w500" />
    </span>
  );
}

export function DiscoverTitlePage({
  api,
  identity,
  kind,
  id,
  category,
  run,
  back,
  browsing,
  follow,
  onTag,
  openPerson,
  openTitle,
  openRequests,
  openSettings,
  openShelf,
}: {
  api: Api;
  identity: Identity;
  kind: DiscoverKind;
  id: string;
  category: BookCategory;
  run: (work: () => Promise<void>) => Promise<void>;
  back: ReturnTo;
  browsing: DiscoverBrowsing;
  follow: (id: string, followed: boolean) => void;
  onTag: (tag: string) => void;
  openPerson: (name: string) => void;
  openTitle: (target: TitleTarget) => void;
  openRequests: () => void;
  openSettings: () => void;
  openShelf: (item: DiscoverItem) => void;
}) {
  const { theme } = useTheme();
  const viewer = useMemo(() => discoverViewer(identity), [identity]);
  const model = useMemo(
    () =>
      new DiscoverTitle(api, { kind, id, category }, viewer, rememberedDiscoverTarget(kind, id)),
    [api, kind, id, category, viewer],
  );
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [settled, setSettled] = useState(false);
  const retry = useFailedLoad();
  useEffect(() => {
    let current = true;
    void run(async () => {
      await model.load();
      if (current) setSettled(true);
    });
    return () => {
      current = false;
    };
  }, [model, run]);
  const title = state.item?.title;
  useEffect(() => {
    if (!title) return;
    document.title = `${title} · Foxytail`;
    return () => {
      document.title = "Discover · Foxytail";
    };
  }, [title]);
  const { item, details } = state;
  const heading = useRef<HTMLHeadingElement>(null);
  const known = item !== null;
  useEffect(() => {
    if (known) heading.current?.focus({ preventScroll: true });
  }, [known]);
  const navigation = (
    <div className="detail-navigation">
      <button type="button" className="media-back button-with-icon" onClick={back.action}>
        <Icon name="back" />
        {back.label}
      </button>
    </div>
  );
  if (!item)
    return (
      <>
        {navigation}
        <PageSpinner label="Loading title" />
      </>
    );
  const provider = isProviderDiscoverKind(kind);
  const facts = details?.title;
  const overview = item.overview ?? facts?.overview;
  const request = async (work: () => Promise<void>) => {
    await work();
    requestedTitles.add(item);
    notify(`${item.title} requested`);
  };
  const libraryId = item.libraryId;
  const openLibrary = libraryId
    ? () => openTitle({ type: item.entity === "movie" ? "movie" : "series", id: libraryId })
    : provider && item.inLibrary
      ? () => openShelf(item)
      : null;
  return (
    <section className="discover-title" aria-label={item.title} aria-busy={!settled && !retry}>
      {navigation}
      <HeroLayout
        backdrop={theme.layout.backdrops && <DiscoverBackdrop api={api} item={item} />}
        cover={<DiscoverCover api={api} kind={kind} item={item} />}
      >
        <h1 ref={heading} tabIndex={-1}>
          {item.title}
        </h1>
        {settled ? (
          <>
            {item.creators.length > 0 && (
              <p className="discover-title-creators">{item.creators.join(", ")}</p>
            )}
            {provider ? (
              <TitleFacts genres={facts?.genres ?? []}>
                {providerTitleFacts(item, details).map((fact) => (
                  <span key={fact}>{fact}</span>
                ))}
              </TitleFacts>
            ) : (
              <TitleFacts details={facts} year={item.year} genres={facts?.genres ?? []} />
            )}
            <TitleTagline details={facts} />
            {overview && <p className="media-overview">{overview}</p>}
            <KeyCrew details={facts} onPerson={openPerson} />
            <DiscoverRequest
              model={model}
              state={state}
              options={discoverRequestOptions(state, kind, viewer)}
              onRequest={() => {
                if (state.audio !== null && !provider) rememberRequestAudio(state.audio);
                void run(() => request(() => model.request()));
              }}
              onRequestVersion={(resolution) =>
                void run(() => request(() => model.requestVersion(resolution)))
              }
              openRequests={openRequests}
              openSettings={openSettings}
              openLibrary={openLibrary}
            >
              {canFollowDiscovered(kind, item, identity.child) && (
                <DiscoverFollow
                  followed={browsing.followed.has(item.id)}
                  onChange={(value) => follow(item.id, value)}
                />
              )}
              <TrailerLink details={facts} labelled />
            </DiscoverRequest>
          </>
        ) : retry ? (
          <button type="button" onClick={retry}>
            Try again
          </button>
        ) : (
          <div className="discover-title-pending" aria-hidden="true">
            {Array.from({ length: 5 }, (_, index) => (
              <span key={index} className="skeleton" />
            ))}
          </div>
        )}
      </HeroLayout>
      {settled && (
        <>
          <TitleCast api={api} details={facts} onPerson={openPerson} />
          {details && details.similar.length > 0 && (
            <DiscoverStrip
              api={api}
              kind={kind}
              title="More like this"
              items={details.similar}
              child={browsing.child}
              followed={browsing.followed}
              onOpen={(similar) =>
                browsing.open({ kind, item: similar, integration: details.integrationId })
              }
              onAction={(key, similar) =>
                browsing.act(key, { kind, item: similar, integration: details.integrationId })
              }
            />
          )}
          <TitleAbout details={facts} onTag={onTag} onPerson={openPerson} />
        </>
      )}
    </section>
  );
}
