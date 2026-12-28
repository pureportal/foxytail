import { useEffect, useState, type ReactElement } from "react";
import { FlatList, Platform, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { ArtworkRef, Identity, PersonSummary } from "@foxytail/contracts";
import {
  catalogSearchScopes,
  emptyUnownedTitles,
  personTitleCount,
  searchCatalog,
  searchUnownedTitles,
  titlePosterIcons,
  unownedKinds,
  type CatalogSearchResults,
  type CatalogSearchScope,
  type TitleTarget,
  type UnownedTitle,
  type UnownedTitles,
} from "@foxytail/features";
import { Button, Chip, ChipRow, pageScroll, useStyles } from "./controls";
import { DiscoverCard, useRailCardWidth } from "./DiscoverCard";
import { DiscoverTitle } from "./DiscoverTitle";
import { FranchiseCard, franchiseCardWidth } from "./Franchises";
import { MediaPoster, usePosterWidth } from "./MediaPoster";
import { PersonCard } from "./PersonPhoto";
import { Text } from "./ThemedText";
import { textStyles } from "./typography";

const minimumQuery = 2;
const askMinimum = 3;
const mixedUnownedLimit = 10;
const deviceLocales = [Intl.DateTimeFormat().resolvedOptions().locale];

type Entry = {
  key: string;
  title: string;
  meta?: string;
  artwork?: ArtworkRef | null;
  watched?: boolean;
  target: TitleTarget;
};

type Found = CatalogSearchResults & { query: string; scope: CatalogSearchScope };

type Unowned = UnownedTitles & { query: string; scope: CatalogSearchScope };

function UnownedRail({
  api,
  titles,
  open,
}: {
  api: Api;
  titles: UnownedTitle[];
  open: (title: UnownedTitle) => void;
}) {
  const width = useRailCardWidth();
  return (
    <View style={{ marginBottom: 20 }}>
      <Text accessibilityRole="header" style={textStyles.section}>
        Not in library
      </Text>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        horizontal
        data={titles}
        keyExtractor={({ kind, item }) => `${kind}:${item.id}`}
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -12 }}
        contentContainerStyle={{ paddingHorizontal: 6, paddingVertical: 6 }}
        renderItem={({ item: title }) => (
          <DiscoverCard
            api={api}
            kind={title.kind}
            item={title.item}
            width={width}
            open={() => open(title)}
          />
        )}
      />
    </View>
  );
}

function PeopleRail({
  api,
  people,
  open,
}: {
  api: Api;
  people: PersonSummary[];
  open: (name: string) => void;
}) {
  return (
    <View style={{ marginBottom: 20 }}>
      <Text accessibilityRole="header" style={textStyles.section}>
        People
      </Text>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        horizontal
        data={people}
        keyExtractor={(person) => person.name}
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -4 }}
        contentContainerStyle={{ paddingVertical: 6 }}
        renderItem={({ item: person }) => (
          <PersonCard
            api={api}
            name={person.name}
            detail={personTitleCount(person)}
            profile={person.profile}
            open={() => open(person.name)}
          />
        )}
      />
    </View>
  );
}

function groups(found: CatalogSearchResults): [string, Entry[], boolean][] {
  return [
    [
      "Movies",
      found.movies.map((movie) => ({
        key: `movie:${movie.id}`,
        title: movie.title,
        meta: movie.year ? String(movie.year) : undefined,
        artwork: movie.artwork,
        watched: movie.watched,
        target: { type: "movie", id: movie.id },
      })),
      false,
    ],
    [
      "Series",
      found.series.map((show) => ({
        key: `series:${show.id}`,
        title: show.title,
        meta: show.kind === "anime" ? "Anime" : undefined,
        artwork: show.artwork,
        target: { type: "series", id: show.id },
      })),
      false,
    ],
    [
      "Books",
      found.books.map((book) => ({
        key: `book:${book.id}`,
        title: book.title,
        meta: [book.authors[0], book.year].filter(Boolean).join(" · ") || undefined,
        artwork: book.artwork,
        target: { type: "book", id: book.id },
      })),
      false,
    ],
    [
      "Albums",
      found.albums.map((album) => ({
        key: `album:${album.id}`,
        title: album.title,
        meta: [album.artists[0]?.name, album.year].filter(Boolean).join(" · ") || undefined,
        artwork: album.artwork,
        target: { type: "release", id: album.id },
      })),
      true,
    ],
  ];
}

function Rail({
  api,
  title,
  entries,
  square,
  claimFocus,
  focused,
  open,
}: {
  api: Api;
  title: string;
  entries: Entry[];
  square: boolean;
  claimFocus: boolean;
  focused: () => void;
  open: (target: TitleTarget) => void;
}) {
  const width = usePosterWidth(square ? "square" : "poster");
  return (
    <View style={{ marginBottom: 20 }}>
      <Text accessibilityRole="header" style={textStyles.section}>
        {title}
      </Text>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        horizontal
        data={entries}
        keyExtractor={(entry) => entry.key}
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -12 }}
        contentContainerStyle={{ paddingHorizontal: 6, paddingVertical: 6 }}
        renderItem={({ item, index }): ReactElement => (
          <MediaPoster
            api={api}
            icon={titlePosterIcons[item.target.type]}
            artwork={item.artwork}
            title={item.title}
            meta={item.meta}
            watched={item.watched}
            shape={square ? "square" : "poster"}
            width={width}
            open={() => open(item.target)}
            {...(claimFocus && index === 0 ? { preferredFocus: true, onFocused: focused } : {})}
          />
        )}
      />
    </View>
  );
}

export function CatalogSearch({
  api,
  query,
  run,
  focusResults,
  resultsFocused,
  open,
  openFranchise,
  openPerson,
  ask,
  discover,
}: {
  api: Api;
  query: string;
  run: (work: () => Promise<void>) => Promise<void>;
  focusResults: boolean;
  resultsFocused: () => void;
  open: (target: TitleTarget) => void;
  openFranchise: (id: string) => void;
  openPerson: (name: string) => void;
  ask?: (question: string) => void;
  discover?: { identity: Identity; openRequests: () => void };
}) {
  const styles = useStyles();
  const [scope, setScope] = useState<CatalogSearchScope>("all");
  const [found, setFound] = useState<Found | null>(null);
  const text = query.trim();
  const [unowned, setUnowned] = useState<Unowned | null>(null);
  const [requesting, setRequesting] = useState<{
    title: UnownedTitle;
    integration: string;
  } | null>(null);
  const discovering = Boolean(discover) && unownedKinds(scope).length > 0;
  useEffect(() => {
    if (!discovering || text.length < minimumQuery) return;
    let current = true;
    const timer = setTimeout(() => {
      void searchUnownedTitles(api, text, deviceLocales, unownedKinds(scope))
        .catch(() => emptyUnownedTitles)
        .then((next) => {
          if (current) setUnowned({ ...next, query: text, scope });
        });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, text, scope, discovering]);
  const unownedTitles =
    discovering && unowned?.query === text && unowned.scope === scope
      ? scope === "all"
        ? unowned.titles.slice(0, mixedUnownedLimit)
        : unowned.titles
      : [];
  useEffect(() => {
    if (text.length < minimumQuery) return;
    let current = true;
    const timer = setTimeout(
      () =>
        void run(async () => {
          const next = await searchCatalog(api, text, scope);
          if (current) setFound({ ...next, query: text, scope });
        }),
      250,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, run, text, scope]);
  const results = found?.query === text && found.scope === scope ? found : null;
  const rails = results ? groups(results).filter(([, entries]) => entries.length > 0) : [];
  const empty =
    results !== null &&
    rails.length === 0 &&
    results.people.length === 0 &&
    results.franchises.length === 0 &&
    unownedTitles.length === 0;
  const firstRail = rails[0]?.[0];
  return (
    <ScrollView {...pageScroll} keyboardShouldPersistTaps="handled">
      <ChipRow>
        {catalogSearchScopes.map(([value, label]) => (
          <Chip
            key={value}
            title={label}
            selected={scope === value}
            action={() => setScope(value)}
          />
        ))}
      </ChipRow>
      {ask && scope === "all" && text.length >= askMinimum && (
        <View style={[styles.row, { marginVertical: 8 }]}>
          <Button icon="sparkles" title={`Ask AI: ${text}`} action={() => ask(text)} />
        </View>
      )}
      {text.length < minimumQuery ? null : results === null ? (
        <Text style={[styles.muted, { marginVertical: 12 }]}>Searching</Text>
      ) : empty ? (
        <Text style={[styles.muted, { marginVertical: 12 }]}>No results</Text>
      ) : (
        <View style={{ marginTop: 8 }}>
          {results.franchises.length > 0 && (
            <View style={{ marginBottom: 20 }}>
              <Text accessibilityRole="header" style={textStyles.section}>
                Franchises
              </Text>
              <FlatList
                removeClippedSubviews={!Platform.isTV}
                horizontal
                data={results.franchises}
                keyExtractor={(franchise) => franchise.id}
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -12 }}
                contentContainerStyle={{ paddingHorizontal: 6, paddingVertical: 6 }}
                renderItem={({ item }) => (
                  <FranchiseCard
                    api={api}
                    franchise={item}
                    width={franchiseCardWidth}
                    open={() => openFranchise(item.id)}
                  />
                )}
              />
            </View>
          )}
          {rails.map(([title, entries, square]) => (
            <Rail
              key={title}
              api={api}
              title={title}
              entries={entries}
              square={square}
              claimFocus={focusResults && title === firstRail}
              focused={resultsFocused}
              open={open}
            />
          ))}
          {results.people.length > 0 && (
            <PeopleRail api={api} people={results.people} open={openPerson} />
          )}
          {unowned && unownedTitles.length > 0 && (
            <UnownedRail
              api={api}
              titles={unownedTitles}
              open={(title) => setRequesting({ title, integration: unowned.integration })}
            />
          )}
        </View>
      )}
      {discover && requesting && (
        <DiscoverTitle
          api={api}
          identity={discover.identity}
          item={requesting.title.item}
          integration={requesting.integration}
          kind={requesting.title.kind}
          run={run}
          close={() => setRequesting(null)}
          openRequests={() => {
            setRequesting(null);
            discover.openRequests();
          }}
        />
      )}
    </ScrollView>
  );
}
