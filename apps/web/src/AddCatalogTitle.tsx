import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ProviderRequests,
  catalogImportKind,
  catalogImportLibraries,
  message,
  waitForProviderOperation,
} from "@foxytail/features";
import {
  allPages,
  type Api,
  list_libraries,
  list_title_providers,
  import_library_catalog,
} from "@foxytail/sdk";
import type { Library, SearchHit, SearchProvider } from "@foxytail/contracts";
import { ErrorNotice } from "./ErrorNotice";
import { Modal } from "./Modal";
import { Disclosure } from "./Disclosure";
import { SectionSpinner, Spinner } from "./Spinner";
import { Icon } from "./Icon";
import { StableLabel } from "./StableLabel";
import "./catalog-import.css";

export function AddCatalogTitle({
  api,
  kind,
  onAdded,
}: {
  api: Api;
  kind: "movie" | "series";
  onAdded: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="primary button-with-icon" onClick={() => setOpen(true)}>
        <Icon name="plus" />
        Add title
      </button>
      {open && (
        <CatalogImportDialog
          api={api}
          kind={kind}
          onAdded={onAdded}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function CatalogImportDialog({
  api,
  kind,
  onAdded,
  onClose,
}: {
  api: Api;
  kind: "movie" | "series";
  onAdded: () => Promise<void>;
  onClose: () => void;
}) {
  const client = useMemo(() => api.sessionClient(), [api]);
  const search = useMemo(() => new ProviderRequests(client), [client]);
  const state = useSyncExternalStore(search.subscribe, search.getSnapshot);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [providers, setProviders] = useState<SearchProvider[]>([]);
  const [library, setLibrary] = useState("");
  const [provider, setProvider] = useState("");
  const [locale, setLocale] = useState(navigator.language);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  const input = useRef<HTMLInputElement>(null);
  const busy = loading || state.searching || state.cancelling || adding !== null;
  useEffect(() => {
    let active = true;
    mounted.current = true;
    void Promise.all([
      allPages((query) => list_libraries(client, query)),
      allPages((query) => list_title_providers(client, query)),
    ])
      .then(([allLibraries, allProviders]) => {
        if (!active) return;
        const libraries = catalogImportLibraries(allLibraries, kind);
        const providers = allProviders.filter((entry) => entry.kinds.includes(kind));
        setLibraries(libraries);
        setProviders(providers);
        setLibrary(libraries[0]?.id ?? "");
        setProvider(providers[0]?.id ?? "");
      })
      .catch((error) => {
        if (active) setError(message(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      mounted.current = false;
      search.clear();
    };
  }, [client, kind, search]);
  useEffect(() => {
    if (!loading) input.current?.focus();
  }, [loading]);
  async function find(page = 1) {
    if (pending.current) return;
    pending.current = true;
    setError("");
    try {
      await search.search({
        integrationId: provider,
        kind,
        query: query.trim(),
        locale,
        page,
        entity: null,
      });
    } catch (error) {
      setError(message(error));
    } finally {
      pending.current = false;
    }
  }
  async function add(hit: SearchHit) {
    if (pending.current) return;
    pending.current = true;
    setAdding(hit.reference.id);
    setError("");
    let imported = false;
    try {
      const result = await import_library_catalog(
        client,
        { id: library },
        {
          integrationId: provider,
          kind: catalogImportKind(
            libraries.find((entry) => entry.id === library),
            kind,
          ),
          reference: hit.reference,
        },
      );
      imported = true;
      setSaved(true);
      await onAdded();
      const current = await waitForProviderOperation(
        client,
        result.artworkOperationId,
        () => mounted.current,
        () => new Promise((resolve) => setTimeout(resolve, 500)),
      );
      if (!mounted.current) return;
      await onAdded();
      if (current?.status === "completed") onClose();
      else setError("Title added, but artwork could not be loaded. Retry artwork from the title.");
    } catch (error) {
      if (mounted.current)
        setError(
          imported
            ? "Title added, but artwork could not be loaded. Retry artwork from the title."
            : message(error),
        );
    } finally {
      pending.current = false;
      setAdding(null);
    }
  }
  return (
    <Modal
      title="Add title"
      className="catalog-import-modal"
      steady
      onClose={onClose}
      busy={busy}
      initialFocus={input}
    >
      {libraries.length > 0 && providers.length > 0 && (
        <p>Add a title to your catalog without downloading media.</p>
      )}
      {error && <ErrorNotice message={error} />}
      {loading ? (
        <SectionSpinner label="Loading…" />
      ) : !libraries.length ? (
        !error && <p>Add a {kind === "movie" ? "movie" : "series"} library in Settings first.</p>
      ) : !providers.length ? (
        <p>Title search is unavailable.</p>
      ) : (
        <>
          <form
            className="catalog-import-form"
            onSubmit={(event) => {
              event.preventDefault();
              void find();
            }}
          >
            <label>
              Search titles
              <input
                ref={input}
                type="search"
                required
                maxLength={200}
                value={query}
                disabled={busy}
                onChange={(event) => {
                  setQuery(event.target.value);
                  search.clear();
                }}
              />
            </label>
            {libraries.length > 1 && (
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
            <Disclosure label="Advanced options" expandedLabel="Hide advanced options">
              <label>
                Language
                <input
                  value={locale}
                  required
                  maxLength={35}
                  pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*"
                  disabled={busy}
                  onChange={(event) => {
                    setLocale(event.target.value);
                    search.clear();
                  }}
                />
              </label>
              {providers.length > 1 && (
                <label>
                  Metadata provider
                  <select
                    value={provider}
                    disabled={busy}
                    onChange={(event) => {
                      setProvider(event.target.value);
                      search.clear();
                    }}
                  >
                    {providers.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </Disclosure>
            <div className="stable-slot">
              <button
                className="primary"
                data-shown={!state.searching || undefined}
                disabled={busy || saved || !query.trim()}
              >
                Search titles
              </button>
              <button
                type="button"
                data-shown={state.searching || undefined}
                onClick={() => void search.cancel().catch((error) => setError(message(error)))}
              >
                <Spinner />
                Cancel search
              </button>
            </div>
          </form>
          {state.page && (
            <>
              <ul className="catalog-import-results" aria-label="Search results">
                {state.page.items.map((hit) => (
                  <li key={`${hit.reference.entity}:${hit.reference.id}`}>
                    <div>
                      <h3>{hit.title}</h3>
                      {hit.year && <span>{hit.year}</span>}
                      {hit.originalTitle && hit.originalTitle !== hit.title && (
                        <p>{hit.originalTitle}</p>
                      )}
                    </div>
                    <button
                      disabled={busy || saved}
                      aria-label={`Add ${hit.title}`}
                      onClick={() => void add(hit)}
                    >
                      {adding === hit.reference.id && <Spinner />}
                      <StableLabel
                        value={adding === hit.reference.id ? "Adding…" : "Add title"}
                        options={["Add title", "Adding…"]}
                      />
                    </button>
                  </li>
                ))}
              </ul>
              {state.page.items.length === 0 && (
                <p role="status">No matching titles. Try another name.</p>
              )}
              {state.page.nextPage && (
                <button disabled={busy} onClick={() => void find(state.page!.nextPage!)}>
                  More results
                </button>
              )}
            </>
          )}
        </>
      )}
      <div className="modal-actions">
        <button disabled={busy} onClick={onClose}>
          <StableLabel value={saved ? "Done" : "Cancel"} options={["Cancel", "Done"]} />
        </button>
      </div>
    </Modal>
  );
}
