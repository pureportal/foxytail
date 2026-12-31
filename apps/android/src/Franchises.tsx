import { useCallback, useEffect, useState, type ReactNode } from "react";
import { FlatList, Platform, Pressable, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type {
  FranchiseDetail,
  FranchisePart,
  FranchiseSummary,
  Identity,
} from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  franchiseContinues,
  franchiseCountLabel,
  franchiseDiscoverItem,
  franchiseProgress,
  franchisesWith,
  loadFranchise,
  loadFranchises,
  loadNextFranchiseTitle,
  nextPart,
  orderedGroups,
  partState,
  partTitle,
  partYear,
  type DiscoverTarget,
  type FranchiseMedia,
  type PartState,
} from "@foxytail/features";
import { useActionMenu, type MenuEntry } from "./ActionMenu";
import { ArtworkImage, artworkFill } from "./ArtworkImage";
import { pageScroll, Button, Chip, ChipRow, IconButton, useStyles, Loading } from "./controls";
import { LibraryViewTabs } from "./LibraryViewTabs";
import { PageHeading } from "./PageHeading";
import { DiscoverImage } from "./DiscoverImage";
import { useDiscover } from "./discover/DiscoverProvider";
import { FranchiseAutoRequest } from "./FranchiseAutoRequest";
import { Icon } from "./Icon";
import { Hero } from "./MediaPoster";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { TitleSection } from "./TitleDetails";
import { usePalette } from "./palette";
import { textStyles } from "./typography";
import { useBack, type ReturnTo } from "./useBack";
import { useCardColumns } from "./useCardColumns";
import { KeptScreen } from "./KeptScreen";
import { useListMemory } from "./useListMemory";
import { usePullToRefresh } from "./usePullToRefresh";
import { gridWindow } from "./gridWindow";

const stateLabels: Partial<Record<PartState, string>> = {
  started: "In progress",
  unavailable: "Not on disk",
  requested: "Requested",
  missing: "Not in library",
  upcoming: "Upcoming",
};

function Progress({ franchise }: { franchise: FranchiseSummary }) {
  const palette = usePalette();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View
        style={{
          flex: 1,
          maxWidth: 160,
          height: 4,
          borderRadius: 2,
          overflow: "hidden",
          backgroundColor: palette.hairlineStrong,
        }}
      >
        <View
          style={{
            width: `${franchiseProgress(franchise)}%`,
            height: "100%",
            backgroundColor: palette.accent,
          }}
        />
      </View>
      <Text style={[textStyles.small, { color: palette.muted }]}>
        {franchiseCountLabel(franchise)}
      </Text>
    </View>
  );
}

function Tile({
  label,
  disabled = false,
  highlighted = false,
  action,
  entries,
  children,
}: {
  label: string;
  disabled?: boolean;
  highlighted?: boolean;
  action: () => void;
  entries: () => MenuEntry[];
  children: ReactNode;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const { pressProps, menu } = useActionMenu(label, disabled ? undefined : entries);
  return (
    <>
      <Pressable
        {...pressProps}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: Platform.isTV ? undefined : disabled }}
        disabled={!Platform.isTV && disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={() => {
          if (!disabled) action();
        }}
        style={({ pressed }) => [
          styles.item,
          { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 4 },
          highlighted && { borderColor: palette.accentBorder },
          focused && styles.focused,
          pressed && styles.pressed,
          disabled && styles.disabled,
        ]}
      >
        {children}
      </Pressable>
      {menu}
    </>
  );
}

export const franchiseCardWidth = Platform.isTV ? 240 : 260;

export function FranchiseCard({
  api,
  franchise,
  width,
  open,
  preferredFocus = false,
  onFocused,
}: {
  api: Api;
  franchise: FranchiseSummary;
  width: number | `${number}%`;
  open: () => void;
  preferredFocus?: boolean;
  onFocused?: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const metrics = themeMetrics(theme);
  const { run, playTitle } = useDiscover();
  const playNext = () =>
    void run(async () => {
      const title = await loadNextFranchiseTitle(api, franchise.id);
      if (title) await playTitle(title);
      else open();
    });
  const entries = (): MenuEntry[] => [
    ...(franchiseContinues(franchise)
      ? [
          {
            title: franchise.started ? "Continue" : "Play",
            icon: "play",
            action: playNext,
          } as const,
        ]
      : []),
    { title: "Details", icon: "info", action: open },
  ];
  const { pressProps, menu } = useActionMenu(franchise.name, entries);
  return (
    <View style={{ width, padding: metrics.gap / 2 }}>
      <Pressable
        {...pressProps}
        accessibilityRole="button"
        accessibilityLabel={`${franchise.name}, ${franchiseCountLabel(franchise)}`}
        hasTVPreferredFocus={Platform.isTV && preferredFocus}
        onFocus={() => {
          setFocused(true);
          onFocused?.();
        }}
        onBlur={() => setFocused(false)}
        onPress={open}
        style={({ pressed }) => ({
          gap: 8,
          transform: [{ scale: focused ? 1.03 : pressed ? 0.98 : 1 }],
        })}
      >
        <View
          style={{
            aspectRatio: 16 / 9,
            borderRadius: metrics.radius,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.raised,
            borderWidth: 1,
            borderColor: palette.hairline,
            outlineColor: palette.accent,
            outlineStyle: "solid",
            outlineWidth: focused ? 2 : 0,
            outlineOffset: 3,
          }}
        >
          <Icon name="franchises" size={24} color={palette.muted} />
          <DiscoverImage
            api={api}
            file={franchise.backdrop ?? franchise.poster}
            size="w500"
            style={[artworkFill, { borderRadius: metrics.radius - 1 }]}
          />
        </View>
        <Text numberOfLines={1} style={textStyles.label}>
          {franchise.name}
        </Text>
        <Progress franchise={franchise} />
      </Pressable>
      {menu}
    </View>
  );
}

function PartRow({
  api,
  part,
  position,
  next,
  disabled,
  requestable,
  open,
  play,
  entries,
}: {
  api: Api;
  part: FranchisePart;
  position: number;
  next: boolean;
  disabled: boolean;
  requestable: boolean;
  open: () => void;
  play: () => void;
  entries: () => MenuEntry[];
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const state = partState(part);
  const artwork = part.movie?.artwork ?? part.series?.artwork;
  const owned = Boolean(part.movie || part.series);
  const playable = state === "owned" || state === "started" || state === "watched";
  const meta = [partYear(part), part.entity === "tv" ? "Series" : null, stateLabels[state]].filter(
    Boolean,
  );
  const poster = { width: 44, height: 66, borderRadius: themeMetrics(theme).radius };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Tile
          label={part.title}
          highlighted={next}
          disabled={disabled || (!owned && !requestable)}
          action={open}
          entries={() => [
            ...(playable ? [{ title: "Play", icon: "play", action: play } as const] : []),
            ...entries(),
          ]}
        >
          <Text
            style={[textStyles.label, { width: 28, textAlign: "center", color: palette.muted }]}
          >
            {position}
          </Text>
          <View
            style={[
              poster,
              {
                overflow: "hidden",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: palette.raised,
                opacity: owned ? 1 : 0.55,
              },
            ]}
          >
            <Icon
              name={part.entity === "movie" ? "movies" : "series"}
              size={18}
              color={palette.muted}
            />
            {artwork ? (
              <ArtworkImage api={api} artwork={artwork} style={artworkFill} />
            ) : (
              <DiscoverImage api={api} file={part.poster} size="w185" style={artworkFill} />
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text numberOfLines={2} style={textStyles.label}>
              {part.title}
            </Text>
            {meta.length > 0 && (
              <Text style={[textStyles.small, { color: palette.muted }]}>{meta.join(" · ")}</Text>
            )}
          </View>
          {state === "watched" && <Icon name="check" size={20} color={palette.accent} />}
        </Tile>
      </View>
      {playable && (
        <IconButton icon="play" label={`Play ${part.title}`} disabled={disabled} action={play} />
      )}
    </View>
  );
}

function FranchisePage({
  api,
  identity,
  detail,
  run,
  busy,
  back,
  select,
  reload,
}: {
  api: Api;
  identity: Identity;
  detail: FranchiseDetail;
  run: (work: () => Promise<void>) => Promise<void>;
  busy: boolean;
  back: ReturnTo;
  select: (id: string) => void;
  reload: () => void;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const { franchise } = detail;
  const [orderKey, setOrderKey] = useState("release");
  const [ownedOnly, setOwnedOnly] = useState(false);
  const { actions, openDiscovered, openTitle, playTitle } = useDiscover();
  useBack(back.action);
  const order = detail.orders.find((entry) => entry.key === orderKey) ?? detail.orders[0];
  const key = order?.key ?? "release";
  const groups = orderedGroups(detail, key, ownedOnly);
  const next = nextPart(orderedGroups(detail, key));
  const requestable = !identity.child && Boolean(detail.integrationId);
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
    <ScrollView {...pageScroll}>
      <View style={styles.row}>
        <Button icon="back" title={back.label} preferredFocus={!next} action={back.action} />
      </View>
      <Hero
        title={franchise.name}
        overview={detail.overview ?? undefined}
        backdrop={
          theme.layout.backdrops && franchise.backdrop ? (
            <DiscoverImage api={api} file={franchise.backdrop} size="w1280" style={artworkFill} />
          ) : undefined
        }
      >
        <Progress franchise={franchise} />
        <View style={styles.row}>
          {next && (
            <Button
              primary
              preferredFocus
              icon="play"
              title={franchise.started ? `Continue with ${next.title}` : `Start with ${next.title}`}
              disabled={busy || partState(next) === "unavailable"}
              action={() => play(next)}
            />
          )}
          {identity.admin && detail.integrationId && (
            <FranchiseAutoRequest api={api} detail={detail} run={run} saved={reload} />
          )}
          {detail.related.map((link) => (
            <Button
              key={link.id}
              icon="franchises"
              title={link.name}
              action={() => select(link.id)}
            />
          ))}
        </View>
      </Hero>
      <View style={styles.row}>
        {detail.orders.length > 1 &&
          detail.orders.map((entry) => (
            <Button
              key={entry.key}
              title={entry.label}
              selected={entry.key === key}
              action={() => setOrderKey(entry.key)}
            />
          ))}
        <Button
          icon="check"
          title="In library"
          selected={ownedOnly}
          action={() => setOwnedOnly(!ownedOnly)}
        />
      </View>
      {groups.map((group, index) => {
        const rows = group.parts.map((part) => {
          position += 1;
          return (
            <PartRow
              key={part.key}
              api={api}
              part={part}
              position={position}
              next={part.key === next?.key}
              disabled={busy}
              requestable={requestable}
              open={() => open(part)}
              play={() => play(part)}
              entries={() =>
                partTitle(part)
                  ? [{ title: "Details", icon: "info", action: () => open(part) }]
                  : actions(discovered(part))
              }
            />
          );
        });
        return group.label ? (
          <TitleSection key={`${key}:${group.label}`} title={group.label}>
            <View>{rows}</View>
          </TitleSection>
        ) : (
          <View key={`${key}:${index}`} style={{ marginTop: 8 }}>
            {rows}
          </View>
        );
      })}
    </ScrollView>
  );
}

export function Franchises({
  api,
  identity,
  run,
  media,
  showLibrary,
  focusViewTabs,
  selected,
  select,
  returnTo,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  media: FranchiseMedia;
  showLibrary: () => void;
  focusViewTabs: boolean;
  selected: string | null;
  select: (id: string | null) => void;
  returnTo?: ReturnTo;
}) {
  const styles = useStyles();
  const [list, setList] = useState<FranchiseSummary[] | null>(null);
  const [detail, setDetail] = useState<FranchiseDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(false);
  const columns = useCardColumns(franchiseCardWidth);
  const memory = useListMemory<FranchiseSummary>("franchises");
  const load = useCallback(
    (id: string | null) =>
      run(async () => {
        setBusy(true);
        try {
          if (id) setDetail(await loadFranchise(api, id));
          else setList(await loadFranchises(api));
        } finally {
          setBusy(false);
        }
      }),
    [api, run],
  );
  const { requested } = useDiscover();
  useEffect(() => {
    void load(selected);
  }, [load, selected, requested]);
  const pullRefresh = usePullToRefresh(run, async () => setList(await loadFranchises(api)));
  const relevant = list ? franchisesWith(list, media) : null;
  const inProgress = (relevant ?? []).filter(
    (franchise) => franchise.started && franchise.watchedCount < franchise.partCount,
  );
  const shown = progress ? inProgress : (relevant ?? []);
  const page =
    selected && detail?.franchise.id === selected ? (
      <FranchisePage
        api={api}
        identity={identity}
        detail={detail}
        run={run}
        busy={busy}
        back={returnTo ?? { label: "Back to franchises", action: () => select(null) }}
        select={select}
        reload={() => void load(selected)}
      />
    ) : null;
  const franchises = (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      {...memory}
      key={columns}
      numColumns={columns}
      {...gridWindow}
      data={shown}
      keyExtractor={(franchise) => franchise.id}
      refreshControl={pullRefresh}
      ListHeaderComponent={
        <>
          <PageHeading
            title={media === "series" ? "Series" : "Movies"}
            tabs={
              <LibraryViewTabs
                franchises
                focused={focusViewTabs}
                showLibrary={showLibrary}
                showFranchises={() => undefined}
              />
            }
          />
          {(inProgress.length > 0 || progress) && (
            <ChipRow>
              <Chip
                title="In progress"
                selected={progress}
                action={() => setProgress((value) => !value)}
              />
            </ChipRow>
          )}
        </>
      }
      ListEmptyComponent={
        list === null ? (
          <Loading label="Loading franchises" />
        ) : (
          <Text style={styles.muted}>No franchises yet</Text>
        )
      }
      renderItem={({ item }) => (
        <FranchiseCard
          api={api}
          franchise={item}
          width={`${100 / columns}%`}
          open={() => select(item.id)}
        />
      )}
    />
  );
  return (
    <>
      <KeptScreen active={!selected}>{franchises}</KeptScreen>
      {page}
    </>
  );
}
