import { useState, type RefObject } from "react";
import type { Api } from "@foxytail/sdk";
import type { FranchiseDetail, FranchisePart, Identity } from "@foxytail/contracts";
import {
  franchiseCountLabel,
  franchiseDiscoverItem,
  franchiseProgress,
  nextPart,
  orderedGroups,
  partState,
  partTitle,
  type DiscoverTarget,
  type TitleTarget,
} from "@foxytail/features";
import { DiscoverImageView } from "../DiscoverPoster";
import { useTitleRequest } from "../discover/useDiscoverActions";
import { Icon } from "../Icon";
import { TabIndicator } from "../TabIndicator";
import { FilterToggle } from "../TitleFilters";
import type { ReturnTo } from "../routes";
import { FranchiseAutoRequest } from "./FranchiseAutoRequest";
import { FranchisePartRow } from "./FranchisePartRow";

const orderStorage = (api: Api, id: string) =>
  `foxytail.watch-order.${api.identity?.profileId}.${id}`;

export function FranchisePage({
  api,
  identity,
  detail,
  heading,
  run,
  busy,
  back,
  onOpenFranchise,
  openTitle,
  playTitle,
  openDiscovered,
  onRequested,
}: {
  api: Api;
  identity: Identity;
  detail: FranchiseDetail;
  heading: RefObject<HTMLHeadingElement | null>;
  run: (work: () => Promise<void>) => Promise<void>;
  busy: boolean;
  back: ReturnTo;
  onOpenFranchise: (id: string) => void;
  openTitle: (target: TitleTarget) => void;
  playTitle: (target: TitleTarget) => Promise<void>;
  openDiscovered: (target: DiscoverTarget) => void;
  onRequested: () => void;
}) {
  const { franchise } = detail;
  const [orderKey, setOrderKey] = useState(
    () => localStorage.getItem(orderStorage(api, franchise.id)) ?? "release",
  );
  const [ownedOnly, setOwnedOnly] = useState(false);
  const order = detail.orders.find((entry) => entry.key === orderKey) ?? detail.orders[0];
  const groups = orderedGroups(detail, order?.key ?? "release", ownedOnly);
  const next = nextPart(orderedGroups(detail, order?.key ?? "release"));
  const progress = franchiseProgress(franchise);
  const canRequest = !identity.child && Boolean(detail.integrationId);
  const requestTitle = useTitleRequest({ api, identity, run });
  const chooseOrder = (key: string) => {
    setOrderKey(key);
    localStorage.setItem(orderStorage(api, franchise.id), key);
  };
  const discovered = (part: FranchisePart): DiscoverTarget => ({
    kind: part.entity === "movie" ? "movie" : "series",
    item: franchiseDiscoverItem(part),
    integration: detail.integrationId!,
  });
  const play = (part: FranchisePart) => {
    const title = partTitle(part);
    if (title) void run(() => playTitle(title));
  };
  const open = (part: FranchisePart) => {
    const title = partTitle(part);
    if (title) openTitle(title);
    else openDiscovered(discovered(part));
  };
  let position = 0;
  return (
    <>
      <div className="detail-navigation">
        <button className="media-back button-with-icon" onClick={back.action}>
          <Icon name="back" />
          {back.label}
        </button>
      </div>
      <header className="franchise-hero">
        <DiscoverImageView
          api={api}
          file={franchise.backdrop}
          size="w1280"
          className="franchise-hero-backdrop"
        />
        <div className="franchise-hero-content">
          <h1 ref={heading} tabIndex={-1}>
            {franchise.name}
          </h1>
          <div className="franchise-progress">
            <span className="franchise-progress-track" aria-hidden="true">
              <span style={{ inlineSize: `${progress}%` }} />
            </span>
            <span>{franchiseCountLabel(franchise)}</span>
          </div>
          {detail.overview && <p className="media-overview">{detail.overview}</p>}
          <div className="media-playback">
            {next && (
              <button
                className="primary button-with-icon"
                disabled={busy || partState(next) === "unavailable"}
                onClick={() => play(next)}
              >
                <Icon name="play" filled />
                {franchise.started ? `Continue with ${next.title}` : `Start with ${next.title}`}
              </button>
            )}
            {identity.admin && detail.integrationId && (
              <FranchiseAutoRequest api={api} detail={detail} run={run} onSaved={onRequested} />
            )}
          </div>
          {detail.related.length > 0 && (
            <ul className="tag-list" aria-label="Related franchises">
              {detail.related.map((link) => (
                <li key={link.id}>
                  <button type="button" onClick={() => onOpenFranchise(link.id)}>
                    {link.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>
      <div className="franchise-toolbar">
        {detail.orders.length > 1 && (
          <nav className="view-tabs" aria-label="Watch order">
            <TabIndicator />
            {detail.orders.map((entry) => (
              <button
                key={entry.key}
                aria-current={entry.key === order?.key ? "page" : undefined}
                onClick={() => chooseOrder(entry.key)}
              >
                {entry.label}
              </button>
            ))}
          </nav>
        )}
        <FilterToggle
          label="In library"
          icon="library"
          pressed={ownedOnly}
          onChange={setOwnedOnly}
        />
      </div>
      {groups.map((group, index) => (
        <section
          key={`${order?.key}:${group.label ?? index}`}
          className="franchise-group"
          aria-label={group.label ?? franchise.name}
        >
          {group.label && <h2>{group.label}</h2>}
          <ol className="franchise-parts">
            {group.parts.map((part) => {
              position += 1;
              return (
                <FranchisePartRow
                  key={part.key}
                  api={api}
                  part={part}
                  position={position}
                  next={part.key === next?.key}
                  busy={busy}
                  canRequest={canRequest}
                  onOpen={() => open(part)}
                  onPlay={() => play(part)}
                  onRequest={() => requestTitle(discovered(part))}
                />
              );
            })}
          </ol>
        </section>
      ))}
    </>
  );
}
