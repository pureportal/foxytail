import { useEffect, useRef, useState, type ReactElement } from "react";
import { FlatList, Platform, ScrollView, TVFocusGuideView, View } from "react-native";
import { ApiError, type Api } from "@foxytail/sdk";
import type { DiscoverGenre, DiscoverItem, DiscoverPage, Identity } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  bookCategoryLabels,
  discoverBookCategories,
  discoverFiltersFor,
  discoverGenresPath,
  discoverTab,
  discoverTabs,
  discoverVariants,
  discoverLanguages,
  discoverListsFor,
  discoverPagePath,
  discoverProviderSetup,
  discoverSearchCopy,
  discoverSorts,
  restrictedDiscoverKinds,
  autoRequestTarget,
  findAutoRequest,
  loadAutoRequests,
  type AutoRequestRule,
  type DiscoverKind,
  type DiscoverList,
  type DiscoverSearch,
} from "@foxytail/features";
import { Choice } from "./Choice";
import { pageScroll, Button, Chip, ChipRow, SearchField, useStyles } from "./controls";
import { PageHeading, Tabs } from "./PageHeading";
import { DiscoverCard, DiscoverCardPlaceholder, useRailCardWidth } from "./DiscoverCard";
import { DiscoverSpotlight } from "./DiscoverSpotlight";
import { DiscoverTitle } from "./DiscoverTitle";
import { AutoRequest } from "./AutoRequest";
import { usePosterColumns } from "./MediaPoster";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";
import { useBack } from "./useBack";
import { FocusRow, rowAnchorMargin } from "./FocusRow";

type Open = (item: DiscoverItem, integration: string) => void;
type DiscoverListEntry = ReturnType<typeof discoverListsFor>[number];
type Run = (work: () => Promise<void>) => Promise<void>;

const sortOptions = discoverSorts.map(([id, label]) => ({ id, label }));
const languageOptions = discoverLanguages.map(([id, label]) => ({ id, label }));
const thisYear = new Date().getFullYear();
const yearOptions = [
  { id: "", label: "Any year" },
  ...Array.from({ length: 40 }, (_, index) => {
    const year = String(thisYear + 1 - index);
    return { id: year, label: year };
  }),
];
const browse: DiscoverSearch = {
  kind: "movie",
  category: "book",
  query: "",
  genre: "",
  year: "",
  sort: "",
  language: "",
  locales: [Intl.DateTimeFormat().resolvedOptions().locale],
};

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

function DiscoverRow({
  api,
  search,
  list,
  label,
  hideOwned,
  featured,
  version,
  run,
  open,
  seeAll,
  seeAllFocus,
  onSetup,
  action,
  anchor,
}: {
  api: Api;
  search: DiscoverSearch;
  list: DiscoverList;
  label: string;
  hideOwned: boolean;
  featured: boolean;
  version: number;
  run: Run;
  open: Open;
  seeAll: () => void;
  seeAllFocus: { preferredFocus?: boolean; onFocused?: () => void };
  onSetup: (code: string) => void;
  action?: ReactElement;
  anchor: (railTop: number | null) => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const width = useRailCardWidth(search.kind === "music" ? "square" : "poster");
  const railTop = useRef(0);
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
  const items = page?.items.filter((item) => !hideOwned || !item.in_library) ?? null;
  if (items && !items.length) return null;
  const choose = (item: DiscoverItem) => open(item, page!.integration_id);

  return (
    <View style={{ marginBottom: metrics.gap }}>
      {featured && items && (
        <FocusRow anchor={() => anchor(null)}>
          <DiscoverSpotlight api={api} kind={search.kind} items={items} open={choose} />
        </FocusRow>
      )}
      {featured && !items && (
        <View
          style={{
            height: Platform.isTV ? 240 : 280,
            marginVertical: metrics.gap / 2,
            borderRadius: metrics.panelRadius,
            borderWidth: 1,
            borderColor: palette.hairline,
            backgroundColor: palette.surface,
          }}
        />
      )}
      <View onLayout={(event) => (railTop.current = event.nativeEvent.layout.y)}>
        <TVFocusGuideView
          trapFocusRight={Platform.isTV}
          style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
        >
          <Text accessibilityRole="header" style={textStyles.section}>
            {label}
          </Text>
          <Button
            title="See all"
            label={`See all ${label.toLowerCase()}`}
            action={seeAll}
            {...seeAllFocus}
          />
          {action}
        </TVFocusGuideView>
        {items ? (
          <FocusRow anchor={() => anchor(railTop.current)}>
            <FlatList
              removeClippedSubviews={!Platform.isTV}
              horizontal
              data={items}
              keyExtractor={(item) => `${item.entity}:${item.id}`}
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -10 }}
              contentContainerStyle={{ paddingVertical: 6 }}
              renderItem={({ item }) => (
                <DiscoverCard
                  api={api}
                  kind={search.kind}
                  item={item}
                  width={width}
                  open={() => choose(item)}
                />
              )}
            />
          </FocusRow>
        ) : (
          <View
            style={{
              flexDirection: "row",
              marginHorizontal: -10,
              paddingVertical: 6,
              overflow: "hidden",
            }}
          >
            {Array.from({ length: 8 }, (_, index) => (
              <DiscoverCardPlaceholder key={index} kind={search.kind} width={width} />
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

function DiscoverGrid({
  api,
  search,
  list,
  hideOwned,
  version,
  header,
  run,
  open,
  onSetup,
}: {
  api: Api;
  search: DiscoverSearch;
  list: DiscoverList | null;
  hideOwned: boolean;
  version: number;
  header: ReactElement;
  run: Run;
  open: Open;
  onSetup: (code: string) => void;
}) {
  const styles = useStyles();
  const grid = usePosterColumns(search.kind === "music" ? "square" : "poster");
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
  const seen = new Set<string>();
  const items: { item: DiscoverItem; integration: string }[] = [];
  for (const page of pages ?? [])
    for (const item of page.items) {
      if (seen.has(item.id) || (hideOwned && item.in_library)) continue;
      seen.add(item.id);
      items.push({ item, integration: page.integration_id });
    }
  const last = pages?.at(-1);
  const more = () => {
    if (!last) return;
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
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      key={grid.columns}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      {...grid.window}
      data={items}
      keyExtractor={({ item }) => `${item.entity}:${item.id}`}
      accessibilityState={{ busy: loading }}
      ListHeaderComponent={header}
      ListEmptyComponent={
        pages ? (
          <Text style={styles.muted}>No titles found</Text>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {Array.from({ length: grid.columns * 2 }, (_, index) => (
              <DiscoverCardPlaceholder
                key={index}
                kind={search.kind}
                width={`${100 / grid.columns}%`}
              />
            ))}
          </View>
        )
      }
      renderItem={({ item: { item, integration } }) => (
        <DiscoverCard
          api={api}
          kind={search.kind}
          item={item}
          width={`${100 / grid.columns}%`}
          open={() => open(item, integration)}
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
  active,
  run,
  openRequests,
  openLibrary,
  initialKind,
}: {
  api: Api;
  identity: Identity;
  active: boolean;
  run: Run;
  openRequests: () => void;
  openLibrary: (tab: "books" | "music") => void;
  initialKind: DiscoverKind;
}) {
  const styles = useStyles();
  const rows = useRef<FlatList<DiscoverListEntry>>(null);
  const [search, setSearch] = useState<DiscoverSearch>(() => ({ ...browse, kind: initialKind }));
  const [list, setList] = useState<DiscoverList | null>(null);
  const [returnList, setReturnList] = useState<DiscoverList | null>(null);
  const [query, setQuery] = useState("");
  const [hideOwned, setHideOwned] = useState(false);
  const [genres, setGenres] = useState<DiscoverGenre[]>([]);
  const [setup, setSetup] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ item: DiscoverItem; integration: string } | null>(
    null,
  );
  const [version, setVersion] = useState(0);
  const [autoRequests, setAutoRequests] = useState<AutoRequestRule[] | null>(null);
  useEffect(() => {
    if (!identity.admin) return;
    let active = true;
    void run(async () => {
      const rules = await loadAutoRequests(api);
      if (active) setAutoRequests(rules);
    });
    return () => {
      active = false;
    };
  }, [api, run, identity.admin]);
  const tabs = discoverTabs.filter(
    ([kind]) => identity.unlocked || !restrictedDiscoverKinds.includes(kind),
  );
  const kind =
    identity.unlocked || !restrictedDiscoverKinds.includes(search.kind) ? search.kind : "movie";
  const variants = discoverVariants(kind);
  const current = { ...search, kind };
  const supported = discoverFiltersFor(kind, current.category);
  const lists = discoverListsFor(kind, current.category);
  const filtered = Boolean(current.genre || current.year || current.language || current.sort);
  const browsing = !list && !current.query.trim() && !filtered;
  useEffect(() => {
    if (query === search.query) return;
    const timer = setTimeout(() => setSearch((value) => ({ ...value, query })), 350);
    return () => clearTimeout(timer);
  }, [query, search.query]);
  useEffect(() => {
    let active = true;
    setGenres([]);
    setSetup(null);
    if (!supported.genre) return;
    void run(async () => {
      const result = await api.request<DiscoverGenre[]>(discoverGenresPath(kind, current.category));
      if (active) setGenres(result);
    });
    return () => {
      active = false;
    };
  }, [api, run, kind, current.category, supported.genre]);
  const autoRequest = (value: DiscoverList, label: string) => {
    const target = autoRequestTarget(kind, value);
    if (!target || !autoRequests) return undefined;
    return (
      <AutoRequest
        api={api}
        target={target}
        label={label}
        rule={findAutoRequest(autoRequests, target)}
        run={run}
        saved={setAutoRequests}
      />
    );
  };
  const clearFilters = () =>
    setSearch((value) => ({ ...value, genre: "", year: "", language: "" }));
  const reset = () => {
    setList(null);
    setQuery("");
    setSearch((value) => ({ ...browse, kind: value.kind, category: value.category }));
  };
  useBack(reset, active && !browsing);
  const choose = (next: DiscoverKind) => {
    setList((value) =>
      value && discoverListsFor(next, current.category).some(([entry]) => entry === value)
        ? value
        : null,
    );
    setSearch((value) => ({ ...value, kind: next, genre: "" }));
  };
  const chooseCategory = (category: DiscoverSearch["category"]) => {
    setList((value) =>
      value && discoverListsFor(kind, category).some(([entry]) => entry === value) ? value : null,
    );
    setSearch((value) => ({ ...value, category, genre: "" }));
  };
  const heading = current.query.trim()
    ? "Search results"
    : (lists.find(([value]) => value === list)?.[1] ?? "Results");
  const provider = discoverProviderSetup(setup, current.category);
  const searchCopy = discoverSearchCopy(kind, current.category);
  const header = (
    <View>
      <PageHeading
        title="Discover"
        tabs={<Tabs options={tabs} value={discoverTab(kind)} change={choose} />}
      />
      {variants.length > 0 && (
        <ChipRow>
          {variants.map(([variant, label]) => (
            <Chip
              key={variant}
              title={label}
              selected={kind === variant}
              action={() => choose(variant)}
            />
          ))}
        </ChipRow>
      )}
      {kind === "books" && (
        <ChipRow>
          {discoverBookCategories.map((category) => (
            <Chip
              key={category}
              title={bookCategoryLabels[category]}
              selected={current.category === category}
              action={() => chooseCategory(category)}
            />
          ))}
        </ChipRow>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
        <SearchField
          style={{ flex: 1, maxWidth: 480 }}
          accessibilityLabel={searchCopy.label}
          placeholder={searchCopy.placeholder}
          value={query}
          maxLength={200}
          onChangeText={setQuery}
          returnKeyType="search"
          onSubmitEditing={() => setSearch((value) => ({ ...value, query }))}
        />
        {supported.sort && (
          <Choice
            icon="sort"
            label="Sort"
            options={sortOptions}
            value={current.sort}
            change={(sort) => setSearch((value) => ({ ...value, sort }))}
          />
        )}
      </View>
      <ChipRow>
        {supported.genre && (
          <Choice
            chip
            label="Genre"
            options={[
              { id: "", label: "Any genre" },
              ...genres.map((genre) => ({ id: genre.id, label: genre.name })),
            ]}
            value={current.genre}
            change={(genre) => setSearch((value) => ({ ...value, genre }))}
          />
        )}
        {supported.year && (
          <Choice
            chip
            label="Year"
            options={yearOptions}
            value={current.year}
            change={(year) => setSearch((value) => ({ ...value, year }))}
          />
        )}
        {supported.language && (
          <Choice
            chip
            label="Language"
            options={languageOptions}
            value={current.language}
            change={(language) => setSearch((value) => ({ ...value, language }))}
          />
        )}
        <Chip
          title="Hide owned"
          selected={hideOwned}
          action={() => setHideOwned((value) => !value)}
        />
        {Boolean(current.genre || current.year || current.language) && (
          <Chip title="Clear all" action={clearFilters} />
        )}
      </ChipRow>
      {!browsing && !provider && (
        <View style={[styles.row, { marginBottom: 4 }]}>
          <Button preferredFocus icon="back" title="Discover" action={reset} />
          <Text accessibilityRole="header" style={[textStyles.section, { marginLeft: 8 }]}>
            {heading}
          </Text>
        </View>
      )}
      {provider && (
        <View style={{ gap: 4, marginVertical: 12 }}>
          <Text accessibilityRole="header" style={textStyles.section}>
            {provider} isn't set up
          </Text>
          <Text style={styles.muted}>
            {identity.admin
              ? `Add ${provider} in Settings.`
              : `Ask an administrator to add ${provider} in Settings.`}
          </Text>
        </View>
      )}
    </View>
  );
  return (
    <>
      {provider ? (
        <ScrollView>{header}</ScrollView>
      ) : browsing ? (
        <FlatList
          ref={rows}
          removeClippedSubviews={!Platform.isTV}
          {...pageScroll}
          data={lists}
          keyExtractor={([value]) => `${kind}:${current.category}:${value}`}
          ListHeaderComponent={header}
          renderItem={({ item: [value, label], index }) => (
            <DiscoverRow
              api={api}
              search={current}
              list={value}
              label={label}
              hideOwned={hideOwned}
              featured={index === 0}
              version={version}
              run={run}
              open={(item, integration) => setSelected({ item, integration })}
              seeAll={() => {
                setReturnList(value);
                setList(value);
              }}
              seeAllFocus={
                returnList === value && list === null
                  ? { preferredFocus: true, onFocused: () => setReturnList(null) }
                  : {}
              }
              onSetup={setSetup}
              action={autoRequest(value, label)}
              anchor={(railTop) =>
                railTop === null
                  ? rows.current?.scrollToOffset({ offset: 0, animated: true })
                  : rows.current?.scrollToIndex({
                      index,
                      viewPosition: 0,
                      viewOffset: rowAnchorMargin - railTop,
                      animated: true,
                    })
              }
            />
          )}
        />
      ) : (
        <DiscoverGrid
          api={api}
          search={current}
          list={list}
          hideOwned={hideOwned}
          version={version}
          header={header}
          run={run}
          open={(item, integration) => setSelected({ item, integration })}
          onSetup={setSetup}
        />
      )}
      {selected && (
        <DiscoverTitle
          api={api}
          identity={identity}
          item={selected.item}
          integration={selected.integration}
          kind={kind}
          run={run}
          close={() => setSelected(null)}
          requested={() => setVersion((value) => value + 1)}
          openRequests={() => {
            setSelected(null);
            openRequests();
          }}
          openLibrary={
            kind === "books" || kind === "music"
              ? () => {
                  setSelected(null);
                  openLibrary(kind);
                }
              : undefined
          }
        />
      )}
    </>
  );
}
