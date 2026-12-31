import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, type Api } from "@foxytail/sdk";
import type { DiscoverItem, DiscoverPage } from "@foxytail/contracts";
import {
  discoverPagePath,
  discoverProviderSetup,
  type DiscoverActionKey,
  type DiscoverList,
  type DiscoverSearch,
  type DiscoverTarget,
} from "@foxytail/features";
import { DiscoverCard, discoverMenu, type DiscoverCardActions } from "./discover/DiscoverCard";
import { DiscoverStrip } from "./discover/DiscoverStrip";
import { DiscoverSpotlight } from "./DiscoverSpotlight";
import { Icon } from "./Icon";
import { InfiniteScroll } from "./InfiniteScroll";
import { MediaGridSkeleton } from "./MediaGridSkeleton";

type Run = (work: () => Promise<void>) => Promise<void>;

export type DiscoverBrowsing = Pick<DiscoverCardActions, "child" | "followed"> & {
  open: (target: DiscoverTarget) => void;
  act: (key: DiscoverActionKey, target: DiscoverTarget) => void;
};

async function loadPage(
  api: Api,
  search: DiscoverSearch,
  cursor: string | null,
  list: DiscoverList | null,
  onSetup: (code: string) => void,
) {
  try {
    return await api.request<DiscoverPage>(discoverPagePath(search, cursor, list));
  } catch (error) {
    if (error instanceof ApiError && discoverProviderSetup(error.code, search.category)) {
      onSetup(error.code);
      return null;
    }
    throw error;
  }
}

type BrowseProps = {
  api: Api;
  search: DiscoverSearch;
  hideOwned: boolean;
  run: Run;
  browsing: DiscoverBrowsing;
  onSetup: (code: string) => void;
  version: number;
};

export function DiscoverRows({
  lists,
  seeAll,
  action,
  ...browse
}: BrowseProps & {
  lists: readonly (readonly [DiscoverList, string])[];
  seeAll: (list: DiscoverList) => void;
  action: (list: DiscoverList, label: string) => ReactNode;
}) {
  const [settled, setSettled] = useState<ReadonlySet<DiscoverList>>(new Set());
  const settle = useCallback(
    (list: DiscoverList) =>
      setSettled((current) => (current.has(list) ? current : new Set(current).add(list))),
    [],
  );
  const pending = lists.findIndex(([list]) => !settled.has(list));
  return lists.map(([list, label], position) => (
    <DiscoverRow
      key={list}
      {...browse}
      list={list}
      label={label}
      seeAll={() => seeAll(list)}
      held={pending !== -1 && position > pending}
      onSettled={settle}
      spotlight={position === 0}
      action={action(list, label)}
    />
  ));
}

function DiscoverRow({
  api,
  search,
  list,
  label,
  hideOwned,
  run,
  browsing,
  seeAll,
  onSetup,
  version,
  held,
  onSettled,
  spotlight,
  action,
}: BrowseProps & {
  list: DiscoverList;
  label: string;
  seeAll: () => void;
  held: boolean;
  onSettled: (list: DiscoverList) => void;
  spotlight: boolean;
  action: ReactNode;
}) {
  const [loaded, setLoaded] = useState<{
    path: string;
    page: DiscoverPage;
  } | null>(null);
  const path = discoverPagePath(search, null, list);
  useEffect(() => {
    let active = true;
    void run(async () => {
      try {
        const next = await loadPage(api, search, null, list, (code) => active && onSetup(code));
        if (active && next) setLoaded({ path, page: next });
      } finally {
        if (active) onSettled(list);
      }
    });
    return () => {
      active = false;
    };
  }, [api, path, run, version]);
  const page = !held && loaded?.path === path ? loaded.page : null;
  const visible = page?.items.filter((item) => !hideOwned || !item.inLibrary);
  if (visible && !visible.length) return null;
  const target = (item: DiscoverItem) => ({
    kind: search.kind,
    item,
    integration: page!.integrationId,
  });
  return (
    <>
      {spotlight &&
        (visible ? (
          <DiscoverSpotlight
            api={api}
            kind={search.kind}
            items={visible}
            open={(item) => browsing.open(target(item))}
            actions={(item) =>
              discoverMenu(search.kind, item, browsing, (key) => browsing.act(key, target(item)))
            }
          />
        ) : (
          <div className="discover-spotlight-loading" aria-hidden="true" />
        ))}
      <DiscoverStrip
        api={api}
        kind={search.kind}
        title={label}
        items={visible ?? null}
        child={browsing.child}
        followed={browsing.followed}
        onOpen={(item) => browsing.open(target(item))}
        onAction={(key, item) => browsing.act(key, target(item))}
      >
        <button type="button" className="discover-see-all" onClick={seeAll}>
          See all
          <Icon name="chevronRight" />
        </button>
        {action}
      </DiscoverStrip>
    </>
  );
}

export function DiscoverGrid({
  api,
  search,
  list,
  hideOwned,
  run,
  browsing,
  onSetup,
  version,
}: BrowseProps & { list: DiscoverList | null }) {
  const [loaded, setLoaded] = useState<{
    path: string;
    pages: DiscoverPage[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const path = discoverPagePath(search, null, list);
  const pages = loaded?.path === path ? loaded.pages : null;
  const loadedCount = pages?.length ?? 1;
  useEffect(() => {
    let active = true;
    setLoading(true);
    void run(async () => {
      try {
        const fresh: DiscoverPage[] = [];
        let cursor: string | null = null;
        do {
          const page = await loadPage(api, search, cursor, list, (code) => active && onSetup(code));
          if (!page) break;
          fresh.push(page);
          cursor = page.nextCursor ?? null;
        } while (cursor && fresh.length < loadedCount);
        if (active && fresh.length) setLoaded({ path, pages: fresh });
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [api, path, run, version]);
  if (!pages) return <MediaGridSkeleton />;
  const seen = new Set<string>();
  const items = pages.flatMap((page) =>
    page.items
      .filter((item) => {
        if (seen.has(item.id) || (hideOwned && item.inLibrary)) return false;
        seen.add(item.id);
        return true;
      })
      .map((item) => ({ item, integration: page.integrationId })),
  );
  const last = pages[pages.length - 1]!;
  const more = () => {
    setLoading(true);
    void run(async () => {
      try {
        const next = await loadPage(api, search, last.nextCursor ?? null, list, onSetup);
        if (next)
          setLoaded((current) =>
            current?.path === path ? { path, pages: [...current.pages, next] } : current,
          );
      } finally {
        setLoading(false);
      }
    });
  };
  return (
    <>
      {items.length ? (
        <ul className="discover-grid" data-kind={search.kind}>
          {items.map(({ item, integration }) => (
            <DiscoverCard
              key={item.id}
              api={api}
              kind={search.kind}
              item={item}
              child={browsing.child}
              followed={browsing.followed}
              onOpen={() => browsing.open({ kind: search.kind, item, integration })}
              onAction={(key) => browsing.act(key, { kind: search.kind, item, integration })}
            />
          ))}
        </ul>
      ) : (
        <div className="empty-state">
          <h2>No titles found</h2>
        </div>
      )}
      {last.nextCursor && (
        <InfiniteScroll
          cursor={last.nextCursor}
          loading={loading}
          label="Loading more titles"
          onMore={more}
        />
      )}
    </>
  );
}
