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
  languageName,
  releaseDateLabel,
  runtimeLabel,
  type RelatedTitleFilter,
} from "@foxytail/features";
import { Button } from "./controls";
import { DiscoverImage } from "./DiscoverImage";
import { artworkFill } from "./ArtworkImage";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";
import { useMinuteClock } from "./useMinuteClock";

type Browse = (filter: RelatedTitleFilter) => void;
type Ending = { duration?: number; resume?: { position: number; duration: number } | null };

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

function LinkChips({
  values,
  field,
  role,
  browse,
}: {
  values: string[];
  field: RelatedTitleFilter["field"];
  role?: string;
  browse: Browse;
}) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {values.map((value, index) => (
        <LinkChip
          key={`${value}:${index}`}
          label={field === "original_language" ? languageName(value) || value : value}
          action={() => browse({ field, value, ...(role ? { role } : {}) })}
        />
      ))}
    </View>
  );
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

export function TitleFacts({
  details,
  year,
  genres,
  extra = [],
  ending,
}: {
  details?: TitleDetails | null;
  year?: number | null;
  genres: string[];
  extra?: string[];
  ending?: Ending;
}) {
  const palette = usePalette();
  const facts = [
    year ? String(year) : null,
    details?.runtime ? runtimeLabel(details.runtime) : null,
    genres.length ? genres.slice(0, 3).join(", ") : null,
    ...extra,
  ].filter((value): value is string => Boolean(value));
  const entries: { key: string; node: ReactNode }[] = [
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
  ];
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", rowGap: 6 }}>
      {entries.map((entry, index) => (
        <View key={entry.key} style={{ flexDirection: "row", alignItems: "center" }}>
          {index > 0 && (
            <View
              style={{
                width: 4,
                height: 4,
                borderRadius: 2,
                marginHorizontal: 12,
                backgroundColor: palette.muted,
              }}
            />
          )}
          {entry.node}
        </View>
      ))}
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

export function KeyCrew({ details, browse }: { details?: TitleDetails | null; browse: Browse }) {
  const palette = usePalette();
  const roles = crewByRole(details?.crew ?? []).filter(([role]) => keyRoles.includes(role));
  if (!roles.length) return null;
  return (
    <View style={{ gap: 8 }}>
      {roles.map(([role, names]) => (
        <View key={role} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={[textStyles.small, { color: palette.muted, minWidth: 84 }]}>{role}</Text>
          <LinkChips values={names} field="crew" role={role} browse={browse} />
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

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

function Person({
  api,
  name,
  role,
  profile,
  browse,
}: {
  api: Api;
  name: string;
  role?: string | null;
  profile?: string | null;
  browse: Browse;
}) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const photo = Platform.isTV ? 84 : 76;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={role ? `${name}, ${role}` : name}
      onPress={() => browse({ field: "cast", value: name })}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        width: photo + 36,
        alignItems: "center",
        gap: 8,
        padding: 4,
        transform: [{ scale: focused ? 1.05 : pressed ? 0.97 : 1 }],
      })}
    >
      <View
        style={{
          width: photo,
          height: photo,
          borderRadius: photo / 2,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: palette.raised,
          borderWidth: 2,
          borderColor: focused ? palette.accent : palette.hairline,
        }}
      >
        <Text style={[textStyles.label, { color: palette.muted }]}>{initials(name)}</Text>
        {profile && <DiscoverImage api={api} file={profile} size="w185" style={artworkFill} />}
      </View>
      <Text
        numberOfLines={2}
        style={[
          textStyles.small,
          {
            fontWeight: "600",
            textAlign: "center",
            color: focused ? palette.accent : palette.text,
          },
        ]}
      >
        {name}
      </Text>
      {role && (
        <Text
          numberOfLines={1}
          style={[textStyles.small, { fontSize: 12, textAlign: "center", color: palette.muted }]}
        >
          {role}
        </Text>
      )}
    </Pressable>
  );
}

export function TitleCast({
  api,
  details,
  browse,
}: {
  api: Api;
  details?: TitleDetails | null;
  browse: Browse;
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
          <Person
            api={api}
            name={item.name}
            role={item.role}
            profile={item.profile}
            browse={browse}
          />
        )}
      />
    </TitleSection>
  );
}

export function TitleAbout({
  details,
  browse,
  tag,
}: {
  details?: TitleDetails | null;
  browse: Browse;
  tag: (tag: string) => void;
}) {
  const palette = usePalette();
  if (!details) return null;
  const crew = crewByRole(details.crew).filter(([role]) => !keyRoles.includes(role));
  const links = (field: RelatedTitleFilter["field"], values: string[], role?: string) =>
    values.length ? <LinkChips values={values} field={field} role={role} browse={browse} /> : null;
  const facts: [string, ReactNode][] = [
    ["Released", releaseDateLabel(details.release_date)],
    ["Original title", details.original_title ?? ""],
    [
      "Original language",
      links("original_language", details.original_language ? [details.original_language] : []),
    ],
    ["Seasons", details.seasons ? String(details.seasons) : ""],
    ["Episodes", details.episodes ? String(details.episodes) : ""],
    ["Status", details.status && details.status !== "Released" ? details.status : ""],
    ["Networks", links("networks", details.networks)],
    ["Studios", links("studios", details.studios)],
    ["Countries", links("countries", details.countries)],
    ["Collection", links("collection", details.collection ? [details.collection] : [])],
    ...crew.map(([role, names]): [string, ReactNode] => [role, links("crew", names, role)]),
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
