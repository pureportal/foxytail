import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, type Api } from "@foxytail/sdk";
import type { DiscoverItem, DiscoverPage } from "@foxytail/contracts";
import {
  discoverItemMeta,
  discoverItemState,
  discoverPagePath,
  discoverProviderSetup,
  isProviderDiscoverKind,
  type DiscoverKind,
  type DiscoverList,
  type DiscoverSearch,
} from "@foxytail/features";
import { BookCover } from "./books/BookCover";
import { DiscoverImageView } from "./DiscoverPoster";
import { DiscoverSpotlight } from "./DiscoverSpotlight";
import { Icon } from "./Icon";
import { MediaGridSkeleton } from "./MediaGridSkeleton";

export type DiscoverOpen = (item: DiscoverItem, integration: string) => void;
type Run = (work: () => Promise<void>) => Promise<void>;

const stateLabels = {
  owned: "In library",
  attention: "Needs attention",
  requested: "Requested",
} as const;

export function DiscoverPlaceholder({ kind, item }: { kind: DiscoverKind; item: DiscoverItem }) {
  if (kind === "books") return <BookCover title={item.title} authors={item.creators} />;
  return <Icon name={kind === "music" ? "music" : item.entity === "movie" ? "movies" : "series"} />;
}

async function loadPage(
  api: Api,
  search: DiscoverSearch,
  page: number,
  list: DiscoverList | null,
  onSetup: (code: string) => void,
) {
  try {
    return await api.request<DiscoverPage>(discoverPagePath(search, page, list));
  } catch (error) {
    if (error instanceof ApiError && discoverProviderSetup(error.code, search.category)) {
      onSetup(error.code);
      return null;
    }
    throw error;
  }
}

function DiscoverCard({
  api,
  kind,
  item,
  open,
}: {
  api: Api;
  kind: DiscoverKind;
  item: DiscoverItem;
  open: () => void;
}) {
  const state = discoverItemState(item);
  const provider = isProviderDiscoverKind(kind);
  const label = [
    item.title,
    provider ? item.creators[0] : (item.year ?? "TBA"),
    !provider && item.rating ? `rated ${item.rating.toFixed(1)} of 10` : null,
    state && stateLabels[state],
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <li
      className="discover-card"
      data-discover-id={`${item.entity}:${item.id}`}
      data-shape={kind === "music" ? "square" : undefined}
    >
      <button type="button" aria-label={label} onClick={open}>
        <span className="discover-card-art">
          <span className="discover-card-missing" aria-hidden="true">
            <DiscoverPlaceholder kind={kind} item={item} />
          </span>
          <DiscoverImageView api={api} file={item.poster} size="w342" />
          {state && (
            <span className="discover-card-state" data-state={state}>
              {state === "owned" && <Icon name="check" />}
              {stateLabels[state]}
            </span>
          )}
        </span>
        <span className="discover-card-title" title={item.title}>
          {item.title}
        </span>
        <span className="discover-card-meta">{discoverItemMeta(item, kind)}</span>
      </button>
    </li>
  );
}

function useStripPaging(ready: boolean) {
  const strip = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    const update = () =>
      setEdges({
        start: element.scrollLeft <= 2,
        end: element.scrollLeft + element.clientWidth >= element.scrollWidth - 2,
      });
    update();
    element.addEventListener("scroll", update, { passive: true });
    const sizes = new ResizeObserver(update);
    sizes.observe(element);
    return () => {
      element.removeEventListener("scroll", update);
      sizes.disconnect();
    };
  }, [ready]);
  const page = (direction: 1 | -1) => {
    const element = strip.current;
    if (!element) return;
    element.scrollBy({
      left: direction * element.clientWidth * 0.85,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };
  return { strip, edges, page };
}

export function DiscoverRow({
  api,
  search,
  list,
  label,
  hideOwned,
  run,
  open,
  seeAll,
  onSetup,
  version,
  spotlight = false,
  action,
}: {
  api: Api;
  search: DiscoverSearch;
  list: DiscoverList;
  label: string;
  hideOwned: boolean;
  run: Run;
  open: DiscoverOpen;
  seeAll: () => void;
  onSetup: (code: string) => void;
  version: number;
  spotlight?: boolean;
  action?: ReactNode;
}) {
  const [loaded, setLoaded] = useState<{ path: string; page: DiscoverPage } | null>(null);
  const path = discoverPagePath(search, 1, list);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const next = await loadPage(api, search, 1, list, (code) => active && onSetup(code));
      if (active && next) setLoaded({ path, page: next });
    });
    return () => {
      active = false;
    };
  }, [api, path, run, version]);
  const page = loaded?.path === path ? loaded.page : null;
  const visible = page?.items.filter((item) => !hideOwned || !item.in_library);
  const { strip, edges, page: turn } = useStripPaging(Boolean(visible?.length));
  if (visible && !visible.length) return null;
  const choose = (item: DiscoverItem) => open(item, page!.integration_id);
  return (
    <>
      {spotlight &&
        (visible ? (
          <DiscoverSpotlight api={api} kind={search.kind} items={visible} open={choose} />
        ) : (
          <div className="discover-spotlight-loading" aria-hidden="true" />
        ))}
      <section className="discover-row" aria-label={label}>
        <header>
          <h2>{label}</h2>
          {action}
          <button type="button" className="discover-see-all" onClick={seeAll}>
            See all
            <Icon name="chevronRight" />
          </button>
          {visible && (
            <div className="discover-row-steps">
              <button
                type="button"
                tabIndex={-1}
                aria-label={`Scroll ${label} back`}
                disabled={edges.start}
                onClick={() => turn(-1)}
              >
                <Icon name="chevronLeft" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label={`Scroll ${label} forward`}
                disabled={edges.end}
                onClick={() => turn(1)}
              >
                <Icon name="chevronRight" />
              </button>
            </div>
          )}
        </header>
        {visible ? (
          <ul ref={strip} className="discover-strip" data-kind={search.kind}>
            {visible.map((item) => (
              <DiscoverCard
                key={item.id}
                api={api}
                kind={search.kind}
                item={item}
                open={() => choose(item)}
              />
            ))}
          </ul>
        ) : (
          <div className="discover-strip-skeleton" data-kind={search.kind} aria-hidden="true">
            {Array.from({ length: 8 }, (_, index) => (
              <span key={index} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export function DiscoverGrid({
  api,
  search,
  list,
  hideOwned,
  run,
  open,
  onSetup,
  version,
}: {
  api: Api;
  search: DiscoverSearch;
  list: DiscoverList | null;
  hideOwned: boolean;
  run: Run;
  open: DiscoverOpen;
  onSetup: (code: string) => void;
  version: number;
}) {
  const [loaded, setLoaded] = useState<{ path: string; pages: DiscoverPage[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const path = discoverPagePath(search, 1, list);
  const pages = loaded?.path === path ? loaded.pages : null;
  const loadedCount = pages?.length ?? 1;
  useEffect(() => {
    let active = true;
    setLoading(true);
    void run(async () => {
      try {
        const fresh = await Promise.all(
          Array.from({ length: loadedCount }, (_, index) =>
            loadPage(api, search, index + 1, list, (code) => active && onSetup(code)),
          ),
        );
        const complete = fresh.filter((page): page is DiscoverPage => page !== null);
        if (active && complete.length) setLoaded({ path, pages: complete });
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
        if (seen.has(item.id) || (hideOwned && item.in_library)) return false;
        seen.add(item.id);
        return true;
      })
      .map((item) => ({ item, integration: page.integration_id })),
  );
  const last = pages[pages.length - 1]!;
  const more = () => {
    setLoading(true);
    void run(async () => {
      try {
        const next = await loadPage(api, search, last.page + 1, list, onSetup);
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
              open={() => open(item, integration)}
            />
          ))}
        </ul>
      ) : (
        <div className="empty-state">
          <h2>No titles found</h2>
        </div>
      )}
      {last.page < last.total_pages && (
        <button type="button" className="discover-more" disabled={loading} onClick={more}>
          {loading ? "Loading…" : "More titles"}
        </button>
      )}
    </>
  );
}
