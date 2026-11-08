import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { ApiError } from "@foxytail/sdk";
import type {
  BookCategory,
  BookDiscoverItem,
  BookDiscoverPage,
  Identity,
  Integration,
  Library,
  RequestCreated,
} from "@foxytail/contracts";
import {
  bookCategoryLabels,
  destinationLibraries,
  isDownloader,
  message,
} from "@foxytail/features";
import { DiscoverImageView } from "../DiscoverPoster";
import { operationResult } from "../DiscoverDetails";
import { Icon } from "../Icon";
import { InfiniteScroll } from "../InfiniteScroll";
import { MediaGridSkeleton } from "../MediaGridSkeleton";
import { Modal } from "../Modal";
import { SearchField } from "../SearchField";
import { Spinner } from "../Spinner";
import { TabIndicator } from "../TabIndicator";
import { notify } from "../Toasts";
import { BookCover } from "./BookCover";
import "../discover.css";

const categories: BookCategory[] = ["book", "children", "comic", "manga"];

function itemState(item: BookDiscoverItem) {
  if (item.in_library) return { state: "owned", label: "In library" } as const;
  if (!item.request) return null;
  return item.request.status === "needs_attention"
    ? ({ state: "attention", label: "Needs attention" } as const)
    : item.request.status === "available"
      ? ({ state: "owned", label: "Available" } as const)
      : ({ state: "requested", label: "Requested" } as const);
}

function RequestDialog({
  api,
  identity,
  page,
  item,
  category,
  onClose,
  onRequested,
  onOpenLibrary,
}: {
  api: Api;
  identity: Identity;
  page: BookDiscoverPage;
  item: BookDiscoverItem;
  category: BookCategory;
  onClose: () => void;
  onRequested: (status: string, id: string) => void;
  onOpenLibrary: () => void;
}) {
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [library, setLibrary] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!identity.admin) return;
    let active = true;
    void Promise.all([
      api.request<Integration[]>("/api/v1/integrations"),
      api.request<Library[]>("/api/v1/libraries"),
    ])
      .then(([integrations, libraries]) => {
        if (!active) return;
        const targets = destinationLibraries(libraries, category).filter(
          (entry) => !entry.protected,
        );
        setIntegrations(integrations.filter((integration) => integration.enabled));
        setLibraries(targets);
        setLibrary(targets[0]?.id ?? "");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, identity.admin, category]);
  const indexer = integrations.find((entry) => entry.kind === "newznab");
  const downloader = integrations.find((entry) => isDownloader(entry.kind) && entry.can_import);
  const automatic = Boolean(identity.admin && indexer && downloader && library);
  const state = itemState(item);
  const submit = async () => {
    setBusy(true);
    setProblem("");
    try {
      const started = await api.request<{ id: string }>("/api/v1/requests/from-provider", "POST", {
        integration_id: page.integration_id,
        reference: { entity: item.entity, id: item.id, locale: "en" },
        kind: category,
        scope: { type: "title" },
        protected: false,
      });
      const finished = await operationResult(api, started.id);
      const created = (finished.result as { request: RequestCreated }).request;
      if (automatic && created.status === "monitoring") {
        const existing = await api.request<{ generation: string } | null>(
          `/api/v1/requests/${created.id}/search-monitor`,
        );
        await api.request(`/api/v1/requests/${created.id}/search-monitor`, "PUT", {
          generation: existing?.generation ?? null,
          indexer_id: indexer!.id,
          decision_profile_id: null,
          policy: {},
          enabled: true,
          interval_seconds: 3600,
          next_search_at: null,
          automatic: {
            downloader_id: downloader!.id,
            library_id: library,
            folder_id: null,
            category: "",
          },
        });
      }
      notify(`Requested ${item.title}`);
      onRequested(created.status, created.id);
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={item.title} className="book-request-modal" onClose={onClose} busy={busy}>
      <div className="book-request">
        <span className="book-request-cover">
          <span className="discover-card-missing">
            <BookCover title={item.title} authors={item.authors} />
          </span>
          <DiscoverImageView api={api} file={item.poster} size="w342" />
        </span>
        <div className="book-request-copy">
          {item.authors.length > 0 && <p className="book-authors">{item.authors.join(", ")}</p>}
          <p className="discover-details-meta">
            {[bookCategoryLabels[category], item.year].filter(Boolean).join(" · ")}
          </p>
          {state?.state === "owned" ? (
            <button type="button" className="primary button-with-icon" onClick={onOpenLibrary}>
              <Icon name="book" />
              Open in library
            </button>
          ) : state ? (
            <p className="book-request-status">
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
                onClick={() => void submit()}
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

export function BookDiscover({
  api,
  identity,
  category,
  query,
  onChange,
  onOpenLibrary,
  onOpenSettings,
}: {
  api: Api;
  identity: Identity;
  category: BookCategory;
  query: string;
  onChange: (category: BookCategory, query: string) => void;
  onOpenLibrary: (title: string) => void;
  onOpenSettings: () => void;
}) {
  const [draft, setDraft] = useState(query);
  const [page, setPage] = useState<BookDiscoverPage | null>(null);
  const [items, setItems] = useState<BookDiscoverItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [selected, setSelected] = useState<BookDiscoverItem | null>(null);
  useEffect(() => setDraft(query), [query]);
  useEffect(() => {
    if (draft.trim() === query) return;
    const timer = setTimeout(() => onChange(category, draft.trim()), 350);
    return () => clearTimeout(timer);
  }, [draft]);
  const load = async (number: number, replace: boolean) => {
    setLoading(true);
    setProblem(null);
    try {
      const params = new URLSearchParams({ category, page: String(number) });
      if (query) params.set("query", query);
      const next = await api.request<BookDiscoverPage>(`/api/v1/books/discover?${params}`);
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
  }, [api, category, query]);
  const providerName = category === "manga" ? "AniList" : "Open Library";
  return (
    <section className="book-discover" aria-label="Find books">
      <nav className="view-tabs category-tabs" aria-label="Book types">
        <TabIndicator />
        {categories.map((entry) => (
          <button
            key={entry}
            aria-current={entry === category ? "page" : undefined}
            onClick={() => onChange(entry, query)}
          >
            {bookCategoryLabels[entry]}
          </button>
        ))}
      </nav>
      <form
        role="search"
        aria-label="Find books"
        className="book-discover-search"
        onSubmit={(event) => {
          event.preventDefault();
          onChange(category, draft.trim());
        }}
      >
        <SearchField
          label={`Search ${providerName}`}
          placeholder={category === "manga" ? "Manga titles" : "Titles or authors"}
          value={draft}
          onChange={setDraft}
          onClear={() => {
            setDraft("");
            onChange(category, "");
          }}
        />
      </form>
      <div className="discover-grid-heading">
        <h2>{query ? `Results for “${query}”` : "Trending"}</h2>
      </div>
      {problem === "book_provider_required" ? (
        <div className="empty-state">
          <h2>{providerName} isn't set up</h2>
          {identity.admin ? (
            <button className="primary" onClick={onOpenSettings}>
              Add {providerName}
            </button>
          ) : (
            <p>Ask an administrator to add {providerName} in Settings.</p>
          )}
        </div>
      ) : problem ? (
        <div className="empty-state">
          <h2>Couldn't load titles</h2>
          <button onClick={() => void load(1, true)}>Try again</button>
        </div>
      ) : loading && items.length === 0 ? (
        <MediaGridSkeleton />
      ) : items.length === 0 ? (
        <div className="empty-state">
          <h2>No titles found</h2>
        </div>
      ) : (
        <ul className="discover-grid" aria-label="Titles">
          {items.map((item) => {
            const state = itemState(item);
            return (
              <li key={item.id} className="discover-card">
                <button
                  type="button"
                  aria-label={[item.title, item.authors[0], state?.label]
                    .filter(Boolean)
                    .join(", ")}
                  onClick={() => setSelected(item)}
                >
                  <span className="discover-card-art">
                    <span className="discover-card-missing" aria-hidden="true">
                      <BookCover title={item.title} authors={item.authors} />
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
                  <span className="discover-card-meta">
                    {[item.authors[0], item.year].filter(Boolean).join(" · ")}
                  </span>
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
          label="Loading more titles"
          onMore={() => void load(page.next_page!, false)}
        />
      )}
      {selected && page && (
        <RequestDialog
          api={api}
          identity={identity}
          page={page}
          item={selected}
          category={category}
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
