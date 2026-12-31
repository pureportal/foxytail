import {
  ratingBadge,
  ratingGroupLabels,
  ratingSourceLabel,
  type PosterIcon,
  type RatingGroup,
  type TitleRating,
} from "@foxytail/features";
import { memo, useState, type ReactNode } from "react";
import { Platform, Pressable, View, useWindowDimensions } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { ArtworkRef } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { ArtworkImage, artworkFill } from "./ArtworkImage";
import { useContentWidth } from "./contentWidth";
import { useTheme } from "./ThemeProvider";
import { useActionMenu, type MenuEntry } from "./ActionMenu";
import { Icon } from "./Icon";
import { ArtworkProgress } from "./ProgressBar";
import { usePalette, type Palette } from "./palette";
import { textStyles } from "./typography";

const artworkStyle = { height: "100%" } as const;

export function usePosterWidth(shape: "poster" | "square" = "poster") {
  const { width, fontScale } = useWindowDimensions();
  const { theme } = useTheme();
  const preferred =
    (Platform.isTV ? themeMetrics(theme).posterWidth * 0.6 : themeMetrics(theme).posterWidth) *
    Math.max(1, fontScale);
  const shaped = shape === "square" ? preferred * 1.15 : preferred;
  return Platform.isTV ? shaped : Math.min(shaped, width * 0.42);
}

export function usePosterColumns(shape: "poster" | "square" = "poster") {
  const { fontScale } = useWindowDimensions();
  const { theme } = useTheme();
  const contentWidth = useContentWidth();
  const minimumColumns =
    contentWidth >= 280 && contentWidth < 600 && fontScale <= 1.3 && theme.layout.posterWidth < 200
      ? 2
      : 1;
  const preferredWidth =
    (Platform.isTV ? themeMetrics(theme).posterWidth * 0.6 : themeMetrics(theme).posterWidth) *
    Math.max(1, fontScale);
  const posterWidth = shape === "square" ? preferredWidth * 1.15 : preferredWidth;
  return Math.max(minimumColumns, Math.floor(contentWidth / posterWidth));
}

export const MediaPoster = memo(function MediaPoster({
  api,
  artwork,
  icon = "movies",
  title,
  meta,
  progress,
  ratings,
  watched = false,
  unavailable = false,
  selected,
  open,
  disabled,
  columns,
  width,
  shape = "poster",
  accessibilityLabel,
  actions,
  preferredFocus = false,
  onFocused,
  children,
}: {
  api: Api;
  artwork?: ArtworkRef | null;
  icon?: PosterIcon;
  title: string;
  meta?: string;
  progress?: number;
  ratings?: readonly TitleRating[];
  watched?: boolean;
  unavailable?: boolean;
  selected?: boolean;
  open?: () => void;
  disabled?: boolean;
  columns?: number;
  width?: number;
  shape?: "poster" | "square";
  accessibilityLabel?: string;
  actions?: () => MenuEntry[];
  preferredFocus?: boolean;
  onFocused?: () => void;
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const { open: openMenu, pressProps, menu } = useActionMenu(title, disabled ? undefined : actions);
  const metrics = themeMetrics(theme);
  const choice = theme.layout.rating;
  const badge = ratings && choice !== "off" ? ratingBadge(ratings, choice) : null;
  const ratingName = ratingGroupLabels[choice as RatingGroup] ?? ratingSourceLabel(choice);
  const detail = [meta, unavailable ? "Not on disk" : null].filter(Boolean).join(" · ");
  const label = [
    accessibilityLabel ?? title,
    accessibilityLabel ? null : detail,
    watched ? "Watched" : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <View style={{ width: width ?? `${100 / (columns ?? 1)}%`, padding: metrics.gap / 2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={badge ? `${label}, ${ratingName} ${badge}` : label}
        accessibilityValue={accessibilityLabel ? { text: title } : undefined}
        accessibilityState={{ disabled: Platform.isTV ? undefined : disabled, selected }}
        disabled={!Platform.isTV && disabled}
        hasTVPreferredFocus={Platform.isTV && preferredFocus}
        onPress={disabled ? undefined : (open ?? openMenu)}
        {...pressProps}
        onFocus={() => {
          setFocused(true);
          onFocused?.();
        }}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          opacity: disabled ? 0.5 : 1,
          transform: [{ scale: focused ? 1.04 : pressed ? 0.98 : 1 }],
        })}
      >
        <View
          style={{
            aspectRatio: shape === "square" ? 1 : 2 / 3,
            borderRadius: metrics.radius,
            backgroundColor: palette.surface,
            borderWidth: 1,
            borderColor: palette.hairline,
            justifyContent: "center",
            outlineColor: palette.accent,
            outlineStyle: "solid",
            outlineWidth: focused ? 2 : 0,
            outlineOffset: 3,
          }}
        >
          {artwork ? (
            <ArtworkImage
              api={api}
              artwork={artwork}
              style={[
                artworkStyle,
                { borderRadius: metrics.radius - 1, opacity: unavailable ? 0.45 : 1 },
              ]}
            />
          ) : (
            <View style={{ alignItems: "center", opacity: 0.7 }}>
              <Icon name={icon} size={40} color={palette.muted} />
            </View>
          )}
          {watched && (
            <View
              style={{
                position: "absolute",
                top: 6,
                left: 6,
                width: 22,
                height: 22,
                borderRadius: 11,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: palette.accent,
              }}
            >
              <Icon name="check" size={13} color={palette.onAccent} />
            </View>
          )}
          {selected !== undefined && (
            <View
              style={{
                position: "absolute",
                top: 6,
                right: 6,
                width: 26,
                height: 26,
                borderRadius: 13,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: selected ? palette.accent : "rgba(0,0,0,0.72)",
              }}
            >
              <Icon
                name={selected ? "check" : "plus"}
                size={15}
                color={selected ? palette.onAccent : "#ffffff"}
              />
            </View>
          )}
          {badge && (
            <View
              style={{
                position: "absolute",
                top: 6,
                right: 6,
                flexDirection: "row",
                alignItems: "center",
                gap: 3,
                paddingHorizontal: 7,
                paddingVertical: 2,
                borderRadius: 999,
                backgroundColor: "rgba(0,0,0,0.72)",
              }}
            >
              <Text style={{ color: "#ffd166", fontSize: 11, lineHeight: 15 }}>★</Text>
              <Text style={{ color: "#ffffff", fontSize: 12, lineHeight: 15, fontWeight: "700" }}>
                {badge}
              </Text>
            </View>
          )}
          {progress !== undefined && progress > 0 && <ArtworkProgress value={progress} />}
        </View>
        <Text
          numberOfLines={1}
          style={[
            textStyles.label,
            { marginTop: 10, color: focused ? palette.accent : palette.text },
          ]}
        >
          {title}
        </Text>
        {detail !== "" && (
          <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
            {detail}
          </Text>
        )}
      </Pressable>
      {children}
      {menu}
    </View>
  );
});

export function heroTextShadow(palette: Palette) {
  return { textShadowColor: palette.shade, textShadowRadius: 10 };
}

export function HeroBackdrop({
  framed = true,
  children,
}: {
  framed?: boolean;
  children: ReactNode;
}) {
  const palette = usePalette();
  const gradients = framed
    ? [
        `linear-gradient(90deg, ${palette.shade} 0%, ${palette.scrim} 50%, ${palette.haze} 80%, ${palette.clear} 100%)`,
        `linear-gradient(0deg, ${palette.background} 0%, ${palette.shade} 18%, ${palette.haze} 50%, ${palette.clear} 75%)`,
      ]
    : [
        `linear-gradient(90deg, ${palette.shade} 0%, ${palette.scrim} 38%, ${palette.haze} 62%, ${palette.clear} 80%, ${palette.scrim} 100%)`,
        `linear-gradient(0deg, ${palette.background} 0%, ${palette.shade} 16%, ${palette.haze} 48%, ${palette.clear} 74%, ${palette.scrim} 100%)`,
      ];
  return (
    <>
      {children}
      {gradients.map((gradient) => (
        <View
          key={gradient}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundImage: gradient,
          }}
        />
      ))}
    </>
  );
}

export function HeroOverview({
  text,
  lines = Platform.isTV ? 4 : 6,
}: {
  text: string;
  lines?: number;
}) {
  const palette = usePalette();
  return (
    <Text
      numberOfLines={lines}
      style={{ color: palette.text, opacity: 0.9, ...heroTextShadow(palette) }}
    >
      {text}
    </Text>
  );
}

export function Hero({
  poster,
  backdrop,
  title,
  meta,
  overview,
  shape = "poster",
  framed = true,
  align = "end",
  children,
}: {
  poster?: ReactNode;
  backdrop?: ReactNode;
  title: string;
  meta?: string;
  overview?: string;
  shape?: "poster" | "square";
  framed?: boolean;
  align?: "start" | "end";
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const metrics = themeMetrics(theme);
  const narrow = !Platform.isTV && width < 600;
  const posterWidth = Platform.isTV ? (framed ? 116 : 136) : narrow ? 96 : 140;
  const cover = poster && (
    <View
      style={{
        width: posterWidth,
        height: shape === "square" ? posterWidth : posterWidth * 1.5,
        borderRadius: metrics.radius,
        borderWidth: 1,
        borderColor: palette.hairlineStrong,
        backgroundColor: palette.raised,
        overflow: "hidden",
      }}
    >
      {poster}
    </View>
  );
  const heading = (
    <>
      <Text
        accessibilityRole="header"
        numberOfLines={3}
        style={[
          textStyles.display,
          !framed && Platform.isTV && { fontSize: 42, lineHeight: 51, letterSpacing: -1.4 },
          heroTextShadow(palette),
        ]}
      >
        {title}
      </Text>
      {meta && (
        <Text style={[textStyles.label, { color: palette.text }, heroTextShadow(palette)]}>
          {meta}
        </Text>
      )}
    </>
  );
  return (
    <View
      style={[
        { overflow: "hidden", marginVertical: metrics.gap / 2, justifyContent: `flex-${align}` },
        framed
          ? {
              borderRadius: metrics.panelRadius,
              backgroundColor: palette.surface,
              borderWidth: 1,
              borderColor: palette.hairline,
              minHeight: backdrop ? (Platform.isTV ? 300 : 320) : undefined,
            }
          : {
              minHeight: backdrop ? (Platform.isTV ? 360 : 380) : undefined,
              borderRadius: backdrop ? metrics.panelRadius : 0,
            },
      ]}
    >
      {backdrop && <HeroBackdrop framed={framed}>{backdrop}</HeroBackdrop>}
      <View
        style={{
          flexDirection: narrow ? "column" : "row",
          alignItems: narrow ? "stretch" : `flex-${align}`,
          gap: Platform.isTV ? (framed ? 20 : 28) : narrow ? 14 : 18,
          padding: Platform.isTV ? 20 : metrics.padding,
          paddingHorizontal: framed || backdrop ? undefined : 0,
        }}
      >
        {narrow && cover ? (
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 14 }}>
            {cover}
            <View style={{ flex: 1, minWidth: 0, gap: 8 }}>{heading}</View>
          </View>
        ) : (
          cover
        )}
        <View style={narrow ? { gap: 10 } : { flex: 1, minWidth: 0, gap: 10 }}>
          {!(narrow && cover) && heading}
          {overview && <HeroOverview text={overview} />}
          {children}
        </View>
      </View>
    </View>
  );
}

export function MediaHero({
  api,
  artwork,
  ...hero
}: {
  api: Api;
  artwork?: ArtworkRef | null;
  title: string;
  meta?: string;
  overview?: string;
  shape?: "poster" | "square";
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  return (
    <Hero
      {...hero}
      framed={false}
      poster={
        artwork ? <ArtworkImage api={api} artwork={artwork} style={artworkFill} /> : undefined
      }
      backdrop={
        theme.layout.backdrops && artwork?.backdropFingerprint ? (
          <ArtworkImage api={api} artwork={artwork} variant="backdrop" style={artworkFill} />
        ) : undefined
      }
    />
  );
}
