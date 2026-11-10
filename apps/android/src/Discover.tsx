import { useEffect, useState, type ReactElement } from "react";
import { FlatList, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { DiscoverGenre, DiscoverItem, DiscoverPage, Identity } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  discoverKinds,
  discoverLists,
  discoverListsFor,
  discoverPagePath,
  discoverSorts,
  restrictedDiscoverKinds,
  type DiscoverKind,
  type DiscoverList,
  type DiscoverSearch,
} from "@foxytail/features";
import { Choice } from "./Choice";
import { Button, SearchField, useStyles } from "./controls";
import { DiscoverCard, useRailCardWidth } from "./DiscoverCard";
import { DiscoverTitle } from "./DiscoverTitle";
import { usePosterColumns } from "./MediaPoster";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";
import { useBack } from "./useBack";

const titleKinds = discoverKinds.filter(([kind]) => kind !== "books" && kind !== "music");
const sortOptions = discoverSorts.map(([id, label]) => ({ id, label }));
const browse: DiscoverSearch = {
  kind: "movie",
  query: "",
  genre: "",
  year: "",
  sort: "",
  language: "",
};

function DiscoverRow({
  api,
  search,
  list,
  label,
  version,
  run,
  open,
  seeAll,
}: {
  api: Api;
  search: DiscoverSearch;
  list: DiscoverList;
  label: string;
  version: number;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (item: DiscoverItem) => void;
  seeAll: () => void;
}) {
  const { theme } = useTheme();
  const width = useRailCardWidth();
  const [items, setItems] = useState<DiscoverItem[] | null>(null);
  const path = discoverPagePath(search, 1, list);
  useEffect(() => {
    let active = true;
    setItems(null);
    void run(async () => {
      const page = await api.request<DiscoverPage>(path);
      if (active) setItems(page.items);
    });
    return () => {
      active = false;
    };
  }, [api, path, run, version]);
  if (items && !items.length) return null;
  return (
    <View style={{ marginBottom: themeMetrics(theme).gap }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text accessibilityRole="header" style={textStyles.section}>
          {label}
        </Text>
        <Button title="See all" label={`See all ${label.toLowerCase()}`} action={seeAll} />
      </View>
      <FlatList
        horizontal
        data={items ?? []}
        keyExtractor={(item) => `${item.entity}:${item.id}`}
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -10, minHeight: items ? undefined : width * 1.5 }}
        contentContainerStyle={{ paddingVertical: 6 }}
        renderItem={({ item }) => (
          <DiscoverCard api={api} item={item} width={width} open={() => open(item)} />
        )}
      />
    </View>
  );
}

function DiscoverGrid({
  api,
  search,
  list,
  version,
  header,
  run,
  open,
}: {
  api: Api;
  search: DiscoverSearch;
  list: DiscoverList | null;
  version: number;
  header: ReactElement;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (item: DiscoverItem) => void;
}) {
  const styles = useStyles();
  const grid = usePosterColumns();
  const [pages, setPages] = useState<DiscoverPage[] | null>(null);
  const [loading, setLoading] = useState(false);
  const path = discoverPagePath(search, 1, list);
  useEffect(() => {
    let active = true;
    setPages(null);
    setLoading(true);
    void run(async () => {
      try {
        const page = await api.request<DiscoverPage>(path);
        if (active) setPages([page]);
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [api, path, run, version]);
  const seen = new Set<string>();
  const items: DiscoverItem[] = [];
  for (const item of (pages ?? []).flatMap((page) => page.items)) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  const last = pages?.at(-1);
  const more = () => {
    if (!last) return;
    setLoading(true);
    void run(async () => {
      try {
        const next = await api.request<DiscoverPage>(discoverPagePath(search, last.page + 1, list));
        setPages((current) => [...(current ?? []), next]);
      } finally {
        setLoading(false);
      }
    });
  };
  return (
    <FlatList
      key={grid.columns}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      data={items}
      keyExtractor={(item) => `${item.entity}:${item.id}`}
      accessibilityState={{ busy: loading }}
      ListHeaderComponent={header}
      ListEmptyComponent={pages ? <Text style={styles.muted}>No titles found</Text> : undefined}
      renderItem={({ item }) => (
        <DiscoverCard
          api={api}
          item={item}
          width={`${100 / grid.columns}%`}
          open={() => open(item)}
        />
      )}
      ListFooterComponent={
        last && last.page < last.total_pages ? (
          <Button title="More titles" busy={loading} action={more} />
        ) : undefined
      }
    />
  );
}

export function Discover({
  api,
  identity,
  run,
  openRequests,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  openRequests: () => void;
}) {
  const styles = useStyles();
  const [search, setSearch] = useState(browse);
  const [list, setList] = useState<DiscoverList | null>(null);
  const [query, setQuery] = useState("");
  const [genres, setGenres] = useState<DiscoverGenre[]>([]);
  const [selected, setSelected] = useState<DiscoverItem | null>(null);
  const [version, setVersion] = useState(0);
  const kinds = titleKinds.filter(
    ([kind]) => identity.unlocked || !restrictedDiscoverKinds.includes(kind),
  );
  const kind = kinds.some(([value]) => value === search.kind) ? search.kind : "movie";
  const current = { ...search, kind };
  const browsing = !list && !current.query.trim() && !current.genre && !current.sort;
  useEffect(() => {
    if (query === search.query) return;
    const timer = setTimeout(() => setSearch((value) => ({ ...value, query })), 350);
    return () => clearTimeout(timer);
  }, [query, search.query]);
  useEffect(() => {
    let active = true;
    setGenres([]);
    void run(async () => {
      const result = await api.request<DiscoverGenre[]>(`/api/v1/discover/genres?kind=${kind}`);
      if (active) setGenres(result);
    });
    return () => {
      active = false;
    };
  }, [api, run, kind]);
  const reset = () => {
    setList(null);
    setQuery("");
    setSearch((value) => ({ ...browse, kind: value.kind }));
  };
  useBack(reset, !browsing);
  const choose = (next: DiscoverKind) => {
    setList(null);
    setSearch((value) => ({ ...value, kind: next, genre: "" }));
  };
  const heading = current.query.trim()
    ? "Search results"
    : (discoverLists.find(([value]) => value === list)?.[1] ?? "Results");
  const header = (
    <View>
      <Text accessibilityRole="header" style={[styles.heading, { marginTop: 4 }]}>
        Discover
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: "row" }}>
          {kinds.map(([value, label]) => (
            <Button
              key={value}
              title={label}
              selected={kind === value}
              action={() => choose(value)}
            />
          ))}
        </View>
      </ScrollView>
      <View style={[styles.row, { gap: 4, marginVertical: 8 }]}>
        <SearchField
          style={{ flexGrow: 1, flexBasis: 260, maxWidth: 420 }}
          accessibilityLabel="Search titles"
          placeholder="Search movies and series"
          value={query}
          maxLength={200}
          onChangeText={setQuery}
          returnKeyType="search"
          onSubmitEditing={() => setSearch((value) => ({ ...value, query }))}
        />
        <Choice
          label="Genre"
          options={[
            { id: "", label: "Any genre" },
            ...genres.map((genre) => ({ id: String(genre.id), label: genre.name })),
          ]}
          value={current.genre}
          change={(genre) => setSearch((value) => ({ ...value, genre }))}
        />
        <Choice
          label="Sort"
          options={sortOptions}
          value={current.sort}
          change={(sort) => setSearch((value) => ({ ...value, sort }))}
        />
      </View>
      {!browsing && (
        <View style={[styles.row, { marginBottom: 4 }]}>
          <Button icon="back" title="Discover" action={reset} />
          <Text accessibilityRole="header" style={[textStyles.section, { marginLeft: 8 }]}>
            {heading}
          </Text>
        </View>
      )}
    </View>
  );
  return (
    <>
      {browsing ? (
        <FlatList
          data={discoverListsFor(kind)}
          keyExtractor={([value]) => `${kind}:${value}`}
          ListHeaderComponent={header}
          renderItem={({ item: [value, label] }) => (
            <DiscoverRow
              api={api}
              search={current}
              list={value}
              label={label}
              version={version}
              run={run}
              open={setSelected}
              seeAll={() => setList(value)}
            />
          )}
        />
      ) : (
        <DiscoverGrid
          api={api}
          search={current}
          list={list}
          version={version}
          header={header}
          run={run}
          open={setSelected}
        />
      )}
      {selected && (
        <DiscoverTitle
          api={api}
          identity={identity}
          item={selected}
          kind={kind}
          run={run}
          close={() => setSelected(null)}
          requested={() => setVersion((value) => value + 1)}
          openRequests={() => {
            setSelected(null);
            openRequests();
          }}
        />
      )}
    </>
  );
}
