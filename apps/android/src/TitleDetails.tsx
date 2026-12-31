import {
  combinedRating,
  ratingGroupLabels,
  ratingSourceLabel,
  ratingText,
} from "@foxytail/features";
import { useState, type ReactNode } from "react";
import { FlatList, Linking, Platform, Pressable, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { TitleDetails } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  crewByRole,
  endsAtLabel,
  relatedTitleText,
  releaseDateLabel,
  runtimeLabel,
  type RelatedTitleFilter,
} from "@foxytail/features";
import { Button } from "./controls";
import { Icon } from "./Icon";
import { PersonCard } from "./PersonPhoto";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";
import { useMinuteClock } from "./useMinuteClock";

type Browse = (filter: RelatedTitleFilter) => void;
type OpenPerson = (name: string) => void;
type Ending = {
  duration?: number;
  resume?: { position: number; duration: number } | null;
};

function EndsAt({ duration, ending }: { duration: number; ending: Ending }) {
  const palette = usePalette();
  const now = useMinuteClock();
  return (
    <Text style={[textStyles.label, { color: palette.text }]}>
      {endsAtLabel(duration, ending.resume, now)}
    </Text>
  );
}

const keyRoles = ["Creator", "Director", "Screenplay", "Writer", "Novel"];

function LinkChip({ label, action }: { label: string; action: () => void }) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={action}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
        paddingLeft: 10,
        paddingRight: 6,
        paddingVertical: 4,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: focused ? palette.accent : palette.hairlineStrong,
        backgroundColor: focused ? palette.surfaceHover : palette.control,
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      <Text style={[textStyles.small, { color: palette.text }]}>{label}</Text>
      <Icon name="chevronRight" size={14} color={focused ? palette.accent : palette.muted} />
    </Pressable>
  );
}

function LinkChips({ links }: { links: { label: string; action: () => void }[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {links.map(({ label, action }, index) => (
        <LinkChip key={`${label}:${index}`} label={label} action={action} />
      ))}
    </View>
  );
}

function personLinks(names: string[], openPerson: OpenPerson) {
  return names.map((name) => ({ label: name, action: () => openPerson(name) }));
}

export function TitleSection({ title, children }: { title: string; children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ marginTop: themeMetrics(theme).gap, gap: 12 }}>
      <Text accessibilityRole="header" style={textStyles.section}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const factSeparatorWidth = 28;

export function TitleFacts({
  details,
  year,
  genres,
  extra = [],
  watched,
  ending,
}: {
  details?: TitleDetails | null;
  year?: number | null;
  genres: string[];
  extra?: string[];
  watched?: { label: string; shown: boolean };
  ending?: Ending;
}) {
  const palette = usePalette();
  const facts = [
    year ? String(year) : null,
    details?.runtime ? runtimeLabel(details.runtime) : null,
    genres.length ? genres.slice(0, 3).join(", ") : null,
    ...extra,
  ].filter((value): value is string => Boolean(value));
  const entries: { key: string; hidden?: boolean; node: ReactNode }[] = [
    ...(details?.certification
      ? [
          {
            key: "certification",
            node: (
              <Text
                style={[
                  textStyles.small,
                  {
                    color: palette.text,
                    borderWidth: 1,
                    borderColor: palette.hairlineStrong,
                    borderRadius: 4,
                    paddingHorizontal: 6,
                  },
                ]}
              >
                {details.certification}
              </Text>
            ),
          },
        ]
      : []),
    ...facts.map((fact) => ({
      key: fact,
      node: <Text style={[textStyles.label, { color: palette.text }]}>{fact}</Text>,
    })),
    ...(ending && (ending.duration || details?.runtime || ending.resume?.duration)
      ? [
          {
            key: "ends",
            node: (
              <EndsAt duration={ending.duration || (details?.runtime ?? 0) * 60} ending={ending} />
            ),
          },
        ]
      : []),
    ...(details && details.ratings.length > 1
      ? (["median", "critics"] as const).flatMap((group) => {
          const score = combinedRating(details.ratings, group);
          return score === null
            ? []
            : [
                {
                  key: group,
                  node: (
                    <Text
                      accessibilityLabel={`${ratingGroupLabels[group]}: ${score.toFixed(1)} out of 10`}
                      style={[textStyles.small, { color: palette.muted }]}
                    >
                      {ratingGroupLabels[group]}{" "}
                      <Text style={[textStyles.label, { color: palette.text }]}>
                        {score.toFixed(1)}
                      </Text>
                    </Text>
                  ),
                },
              ];
        })
      : []),
    ...(details?.ratings ?? []).map((rating) => {
      const source = ratingSourceLabel(rating.source);
      return {
        key: rating.source,
        node: (
          <Text
            accessibilityLabel={`${source}: ${rating.value} out of ${rating.scale}`}
            style={[textStyles.small, { color: palette.muted }]}
          >
            {source}{" "}
            <Text style={[textStyles.label, { color: palette.text }]}>{ratingText(rating)}</Text>
          </Text>
        ),
      };
    }),
    ...(watched
      ? [
          {
            key: "watched",
            hidden: !watched.shown,
            node: (
              <Text
                style={[
                  textStyles.label,
                  { color: palette.text, fontVariant: ["tabular-nums" as const] },
                ]}
              >
                {watched.label}
              </Text>
            ),
          },
        ]
      : []),
  ];
  return (
    <View style={{ overflow: "hidden" }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          rowGap: 6,
          marginLeft: -factSeparatorWidth,
        }}
      >
        {entries.map((entry) => (
          <View
            key={entry.key}
            accessibilityElementsHidden={entry.hidden}
            importantForAccessibility={entry.hidden ? "no-hide-descendants" : undefined}
            style={{ flexDirection: "row", alignItems: "center", opacity: entry.hidden ? 0 : 1 }}
          >
            <View
              style={{
                width: 4,
                height: 4,
                borderRadius: 2,
                marginHorizontal: (factSeparatorWidth - 4) / 2,
                backgroundColor: palette.muted,
              }}
            />
            {entry.node}
          </View>
        ))}
      </View>
    </View>
  );
}

export function TitleTagline({ details }: { details?: TitleDetails | null }) {
  const palette = usePalette();
  return details?.tagline ? (
    <Text style={[textStyles.body, { fontStyle: "italic", color: palette.muted }]}>
      {details.tagline}
    </Text>
  ) : null;
}

export function KeyCrew({
  details,
  openPerson,
}: {
  details?: TitleDetails | null;
  openPerson: OpenPerson;
}) {
  const palette = usePalette();
  const roles = crewByRole(details?.crew ?? []).filter(([role]) => keyRoles.includes(role));
  if (!roles.length) return null;
  return (
    <View style={{ gap: 8 }}>
      {roles.map(([role, names]) => (
        <View key={role} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={[textStyles.small, { color: palette.muted, minWidth: 84 }]}>{role}</Text>
          <LinkChips links={personLinks(names, openPerson)} />
        </View>
      ))}
    </View>
  );
}

export function TrailerButton({
  details,
  run,
}: {
  details?: TitleDetails | null;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const trailer = details?.trailer;
  if (!trailer) return null;
  return (
    <Button
      icon="movies"
      label="Play trailer"
      action={() =>
        void run(() =>
          Linking.openURL(`https://www.youtube.com/watch?v=${encodeURIComponent(trailer)}`),
        )
      }
    />
  );
}

export function TitleCast({
  api,
  details,
  openPerson,
}: {
  api: Api;
  details?: TitleDetails | null;
  openPerson: OpenPerson;
}) {
  const cast = details?.cast;
  if (!cast?.length) return null;
  return (
    <TitleSection title="Cast">
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        horizontal
        data={cast}
        keyExtractor={(person, index) => `${person.name}:${index}`}
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -4 }}
        renderItem={({ item }) => (
          <PersonCard
            api={api}
            name={item.name}
            detail={item.role}
            profile={item.profile}
            open={() => openPerson(item.name)}
          />
        )}
      />
    </TitleSection>
  );
}

export function TitleAbout({
  details,
  browse,
  openPerson,
  tag,
}: {
  details?: TitleDetails | null;
  browse?: Browse;
  openPerson: OpenPerson;
  tag: (tag: string) => void;
}) {
  const palette = usePalette();
  if (!details) return null;
  const crew = crewByRole(details.crew).filter(([role]) => !keyRoles.includes(role));
  const links = (field: RelatedTitleFilter["field"], values: string[]) => {
    const labels = values.map((value) => relatedTitleText({ field, value }));
    if (!values.length || !browse) return labels.join(", ");
    return (
      <LinkChips
        links={values.map((value, index) => ({
          label: labels[index]!,
          action: () => browse({ field, value }),
        }))}
      />
    );
  };
  const facts: [string, ReactNode][] = [
    ["Released", releaseDateLabel(details.releaseDate)],
    ["Original title", details.originalTitle ?? ""],
    [
      "Original language",
      links("original_language", details.originalLanguage ? [details.originalLanguage] : []),
    ],
    ["Seasons", details.seasons ? String(details.seasons) : ""],
    ["Episodes", details.episodes ? String(details.episodes) : ""],
    ["Status", details.status && details.status !== "Released" ? details.status : ""],
    ["Networks", links("networks", details.networks)],
    ["Studios", links("studios", details.studios)],
    ["Countries", links("countries", details.countries)],
    ["Collection", links("collection", details.collection ? [details.collection] : [])],
    ...crew.map(([role, names]): [string, ReactNode] => [
      role,
      <LinkChips links={personLinks(names, openPerson)} />,
    ]),
  ];
  const shown = facts.filter(([, value]) => value);
  if (!shown.length && !details.keywords.length) return null;
  return (
    <TitleSection title="About">
      {shown.map(([label, value]) => (
        <View key={label} style={{ flexDirection: "row", alignItems: "flex-start", gap: 16 }}>
          <Text style={[textStyles.small, { color: palette.muted, width: 140, paddingTop: 4 }]}>
            {label}
          </Text>
          <View style={{ flex: 1 }}>
            {typeof value === "string" ? (
              <Text style={[textStyles.body, { color: palette.text }]}>{value}</Text>
            ) : (
              value
            )}
          </View>
        </View>
      ))}
      {details.keywords.length > 0 && (
        <View accessibilityLabel="Tags" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {details.keywords.map((keyword) => (
            <LinkChip key={keyword} label={keyword} action={() => tag(keyword)} />
          ))}
        </View>
      )}
    </TitleSection>
  );
}
