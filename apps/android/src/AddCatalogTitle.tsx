import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Keyboard, ScrollView, View } from "react-native";
import {
  allPages,
  import_library_catalog,
  list_libraries,
  list_title_providers,
  type Api,
} from "@foxytail/sdk";
import type { Library, SearchHit, SearchProvider } from "@foxytail/contracts";
import {
  ProviderRequests,
  catalogImportKind,
  catalogImportLibraries,
  message,
  waitForProviderOperation,
  type CatalogImportKind,
} from "@foxytail/features";
import { Choice } from "./Choice";
import { Button, Field, useStyles } from "./controls";
import { Disclosure } from "./Disclosure";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

const artworkFailure =
  "Title added, but artwork could not be loaded. Retry artwork from the title.";
const deviceLocale = Intl.DateTimeFormat().resolvedOptions().locale || "en";

export function AddCatalogTitle({
  api,
  kind,
  onAdded,
}: {
  api: Api;
  kind: CatalogImportKind;
  onAdded: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon="plus" title="Add title" primary action={() => setOpen(true)} />
      {open && (
        <CatalogImport api={api} kind={kind} onAdded={onAdded} close={() => setOpen(false)} />
      )}
    </>
  );
}

function CatalogImport({
  api,
  kind,
  onAdded,
  close,
}: {
  api: Api;
  kind: CatalogImportKind;
  onAdded: () => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const client = useMemo(() => api.sessionClient(), [api]);
  const search = useMemo(() => new ProviderRequests(client), [client]);
  const state = useSyncExternalStore(search.subscribe, search.getSnapshot);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [providers, setProviders] = useState<SearchProvider[]>([]);
  const [library, setLibrary] = useState("");
  const [provider, setProvider] = useState("");
  const [locale, setLocale] = useState(deviceLocale);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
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
      .catch((failure: unknown) => {
        if (active) setError(message(failure));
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
  async function find(page = 1) {
    if (pending.current) return;
    pending.current = true;
    Keyboard.dismiss();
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
    } catch (failure) {
      setError(message(failure));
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
      if (current?.status === "completed") close();
      else setError(artworkFailure);
    } catch (failure) {
      if (mounted.current) setError(imported ? artworkFailure : message(failure));
    } finally {
      pending.current = false;
      setAdding(null);
    }
  }
  return (
    <ThemedModal title="Add title" close={close} closeDisabled={adding !== null}>
      <ScrollView
        style={{ flexGrow: 0, flexShrink: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.form}
      >
        {!!error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
        {loading ? (
          <Text style={styles.muted}>Loading…</Text>
        ) : !libraries.length ? (
          !error && (
            <Text style={styles.text}>
              Add a {kind === "movie" ? "movie" : "series"} library in Settings first.
            </Text>
          )
        ) : !providers.length ? (
          <Text style={styles.text}>Title search is unavailable.</Text>
        ) : (
          <>
            <Field
              label="Search titles"
              value={query}
              maxLength={200}
              editable={!busy}
              autoFocus
              returnKeyType="search"
              onChangeText={(value) => {
                setQuery(value);
                search.clear();
              }}
              onSubmitEditing={() => {
                if (query.trim() && !saved) void find();
              }}
            />
            {libraries.length > 1 && (
              <Choice
                label="Library"
                value={library}
                disabled={busy}
                options={libraries.map((entry) => ({ id: entry.id, label: entry.name }))}
                change={setLibrary}
              />
            )}
            <Disclosure
              label="Advanced options"
              summary={<Text style={[styles.text, { flex: 1 }]}>Advanced options</Text>}
            >
              <Field
                label="Language"
                value={locale}
                maxLength={35}
                editable={!busy}
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={(value) => {
                  setLocale(value);
                  search.clear();
                }}
              />
              {providers.length > 1 && (
                <Choice
                  label="Metadata provider"
                  value={provider}
                  disabled={busy}
                  options={providers.map((entry) => ({ id: entry.id, label: entry.name }))}
                  change={(value) => {
                    setProvider(value);
                    search.clear();
                  }}
                />
              )}
            </Disclosure>
            <View style={styles.row}>
              <Button
                primary
                title={state.searching ? "Searching…" : "Search titles"}
                busy={state.searching}
                disabled={busy || saved || !query.trim()}
                action={() => void find()}
              />
              {state.searching && (
                <Button
                  title="Cancel search"
                  action={() =>
                    void search.cancel().catch((failure: unknown) => setError(message(failure)))
                  }
                />
              )}
            </View>
            {state.page?.items.map((hit) => (
              <View key={`${hit.reference.entity}:${hit.reference.id}`} style={styles.item}>
                <Text style={styles.text}>
                  {hit.title}
                  {hit.year ? ` (${hit.year})` : ""}
                </Text>
                {!!hit.originalTitle && hit.originalTitle !== hit.title && (
                  <Text style={styles.muted}>{hit.originalTitle}</Text>
                )}
                <View style={styles.row}>
                  <Button
                    title={adding === hit.reference.id ? "Adding…" : "Add title"}
                    label={`Add ${hit.title}`}
                    busy={adding === hit.reference.id}
                    disabled={busy || saved}
                    action={() => void add(hit)}
                  />
                </View>
              </View>
            ))}
            {state.page?.items.length === 0 && (
              <Text style={styles.muted}>No matching titles. Try another name.</Text>
            )}
            {state.page?.nextPage && (
              <Button
                title="More results"
                disabled={busy}
                action={() => void find(state.page!.nextPage!)}
              />
            )}
          </>
        )}
      </ScrollView>
      <Button title={saved ? "Done" : "Cancel"} disabled={busy} action={close} />
    </ThemedModal>
  );
}
