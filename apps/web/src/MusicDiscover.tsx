import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { ApiError } from "@foxytail/sdk";
import type {
  Identity,
  MusicDiscoverItem,
  MusicDiscoverPage,
  MusicList,
} from "@foxytail/contracts";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon } from "./Icon";
import { InfiniteScroll } from "./InfiniteScroll";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { Modal } from "./Modal";
import { SearchField } from "./SearchField";
import { Spinner } from "./Spinner";
import { TabIndicator } from "./TabIndicator";
import { notify } from "./Toasts";
import { useProviderRequest } from "./useProviderRequest";
import "./music-discover.css";

const lists: [MusicList, string][] = [
  ["trending", "Trending this week"],
  ["popular", "Popular this year"],
  ["new", "New releases"],
];

function itemState(item: MusicDiscoverItem) {
  if (item.in_library) return { state: "owned", label: "In library" } as const;
  if (!item.request) return null;
  return item.request.status === "needs_attention"
    ? ({ state: "attention", label: "Needs attention" } as const)
    : item.request.status === "available"
      ? ({ state: "owned", label: "Available" } as const)
      : ({ state: "requested", label: "Requested" } as const);
}

function itemMeta(item: MusicDiscoverItem) {
  return [item.artists[0], item.release_type, item.year].filter(Boolean).join(" · ");
}

function RequestDialog({
  api,
  identity,
  page,
  item,
  onClose,
  onRequested,
  onOpenLibrary,
}: {
  api: Api;
  identity: Identity;
  page: MusicDiscoverPage;
  item: MusicDiscoverItem;
  onClose: () => void;
  onRequested: (status: string, id: string) => void;
  onOpenLibrary: () => void;
}) {
  const { libraries, library, setLibrary, automatic, busy, problem, submit } = useProviderRequest({
    api,
    identity,
    kind: "music",
    integrationId: page.integration_id,
    reference: { entity: item.entity, id: item.id },
  });
  const state = itemState(item);
  const request = async () => {
    const created = await submit();
    if (!created) return;
    notify(`Requested ${item.title}`);
    onRequested(created.status, created.id);
  };
  return (
    <Modal title={item.title} className="music-request-modal" onClose={onClose} busy={busy}>
      <div className="music-request">
        <span className="music-request-cover">
          <span className="discover-card-missing" aria-hidden="true">
            <Icon name="music" />
          </span>
          <DiscoverImageView api={api} file={item.poster} size="w342" />
        </span>
        <div className="music-request-copy">
          {item.artists.length > 0 && <p className="music-artists">{item.artists.join(", ")}</p>}
          <p className="discover-details-meta">
            {[item.release_type, item.release_date ?? item.year].filter(Boolean).join(" · ")}
          </p>
          {state?.state === "owned" ? (
            <button type="button" className="primary button-with-icon" onClick={onOpenLibrary}>
              <Icon name="music" />
              Open in library
            </button>
          ) : state ? (
            <p className="music-request-status">
              <Icon name="clock" />
              {state.label}
            </p>
          ) : (
            <>
              {identity.admin && libraries.length > 1 && (
                <label>
                  Library
                  <select
                    value={library}
                    disabled={busy}
                    onChange={(event) => setLibrary(event.target.value)}
                  >
                    {libraries.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                className="primary button-with-icon"
                disabled={busy}
                onClick={() => void request()}
              >
                {busy ? <Spinner /> : <Icon name={automatic ? "download" : "plus"} />}
                {automatic ? "Request and download" : "Request"}
              </button>
            </>
          )}
          {problem && <p role="alert">{problem}</p>}
        </div>
      </div>
    </Modal>
  );
}

export function MusicDiscover({
  api,
  identity,
  list,
  query,
  onChange,
  onOpenLibrary,
  onOpenSettings,
}: {
  api: Api;
  identity: Identity;
  list: MusicList;
  query: string;
  onChange: (list: MusicList, query: string) => void;
  onOpenLibrary: (title: string) => void;
  onOpenSettings: () => void;
}) {
  const [draft, setDraft] = useState(query);
  const [page, setPage] = useState<MusicDiscoverPage | null>(null);
  const [items, setItems] = useState<MusicDiscoverItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [selected, setSelected] = useState<MusicDiscoverItem | null>(null);
  useEffect(() => setDraft(query), [query]);
  useEffect(() => {
    if (draft.trim() === query) return;
    const timer = setTimeout(() => onChange(list, draft.trim()), 350);
    return () => clearTimeout(timer);
  }, [draft]);
  const load = async (number: number, replace: boolean) => {
    setLoading(true);
    setProblem(null);
    try {
      const params = new URLSearchParams({ list, page: String(number) });
      if (query) params.set("query", query);
      const next = await api.request<MusicDiscoverPage>(`/api/v1/music/discover?${params}`);
      setPage(next);
      setItems((current) => {
        const combined = replace ? next.items : [...current, ...next.items];
        const seen = new Set<string>();
        return combined.filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)));
      });
    } catch (error) {
      setProblem(error instanceof ApiError ? error.code : "request_failed");
      if (replace) setItems([]);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setItems([]);
    setPage(null);
    void load(1, true);
  }, [api, list, query]);
  return (
    <section className="music-discover" aria-label="Find music">
      <nav className="view-tabs category-tabs" aria-label="Music lists">
        <TabIndicator />
        {lists.map(([value, label]) => (
          <button
            key={value}
            aria-current={!query && value === list ? "page" : undefined}
            onClick={() => {
              setDraft("");
              onChange(value, "");
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <form
        role="search"
        aria-label="Find music"
        className="music-discover-search"
        onSubmit={(event) => {
          event.preventDefault();
          onChange(list, draft.trim());
        }}
      >
        <SearchField
          label="Search MusicBrainz"
          placeholder="Albums or artists"
          value={draft}
          onChange={setDraft}
          onClear={() => {
            setDraft("");
            onChange(list, "");
          }}
        />
      </form>
      {query && (
        <div className="discover-grid-heading">
          <h2>{`Results for “${query}”`}</h2>
        </div>
      )}
      {problem === "music_provider_required" || problem === "provider_contact_required" ? (
        <div className="empty-state">
          <h2>MusicBrainz isn't set up</h2>
          {identity.admin ? (
            <button className="primary" onClick={onOpenSettings}>
              Add MusicBrainz
            </button>
          ) : (
            <p>Ask an administrator to add MusicBrainz in Settings.</p>
          )}
        </div>
      ) : problem ? (
        <div className="empty-state">
          <h2>Couldn't load albums</h2>
          <button onClick={() => void load(1, true)}>Try again</button>
        </div>
      ) : loading && items.length === 0 ? (
        <MediaGridSkeleton />
      ) : items.length === 0 ? (
        <div className="empty-state">
          <h2>No albums found</h2>
        </div>
      ) : (
        <ul className="discover-grid" aria-label="Albums">
          {items.map((item) => {
            const state = itemState(item);
            return (
              <li key={item.id} className="discover-card">
                <button
                  type="button"
                  aria-label={[item.title, item.artists[0], state?.label]
                    .filter(Boolean)
                    .join(", ")}
                  onClick={() => setSelected(item)}
                >
                  <span className="discover-card-art">
                    <span className="discover-card-missing" aria-hidden="true">
                      <Icon name="music" />
                    </span>
                    <DiscoverImageView api={api} file={item.poster} size="w342" />
                    {state && (
                      <span className="discover-card-state" data-state={state.state}>
                        {state.state === "owned" && <Icon name="check" />}
                        {state.label}
                      </span>
                    )}
                  </span>
                  <span className="discover-card-title" title={item.title}>
                    {item.title}
                  </span>
                  <span className="discover-card-meta">{itemMeta(item)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {page?.next_page && items.length > 0 && !problem && (
        <InfiniteScroll
          cursor={String(page.next_page)}
          loading={loading}
          label="Loading more albums"
          onMore={() => void load(page.next_page!, false)}
        />
      )}
      {selected && page && (
        <RequestDialog
          api={api}
          identity={identity}
          page={page}
          item={selected}
          onClose={() => setSelected(null)}
          onOpenLibrary={() => onOpenLibrary(selected.title)}
          onRequested={(status, id) => {
            setItems((current) =>
              current.map((entry) =>
                entry.id === selected.id ? { ...entry, request: { id, status } } : entry,
              ),
            );
            setSelected(null);
          }}
        />
      )}
    </section>
  );
}
