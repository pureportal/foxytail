import { useState, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from "react-native";
import type { Api } from "@foxytail/sdk";
import type { ArtworkRef } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { ArtworkImage, artworkFill } from "./ArtworkImage";
import { useTheme } from "./ThemeProvider";
import { ThemedModal } from "./ThemedModal";
import { Button } from "./controls";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

export type PosterAction = { title: string; action: () => void; disabled?: boolean };

export function usePosterColumns(shape: "poster" | "square" = "poster") {
  const { width, fontScale } = useWindowDimensions();
  const { theme } = useTheme();
  const [available, setAvailable] = useState<{ width: number; height: number } | null>(null);
  const contentWidth = available?.width ?? width - 48;
  const minimumColumns =
    contentWidth >= 280 &&
    contentWidth < 600 &&
    fontScale <= 1.3 &&
    theme.layout.posters !== "large"
      ? 2
      : 1;
  const preferredWidth =
    (Platform.isTV ? themeMetrics(theme).posterWidth * 0.74 : themeMetrics(theme).posterWidth) *
    Math.max(1, fontScale);
  const posterWidth = shape === "square" ? preferredWidth * 1.15 : preferredWidth;
  const columns = Math.max(minimumColumns, Math.floor(contentWidth / posterWidth));
  return {
    columns,
    onLayout: (event: LayoutChangeEvent) => setAvailable(event.nativeEvent.layout),
  };
}

export function MediaPoster({
  api,
  artwork,
  title,
  meta,
  progress,
  open,
  disabled,
  columns,
  shape = "poster",
  accessibilityLabel,
  actions,
  children,
}: {
  api: Api;
  artwork?: ArtworkRef | null;
  title: string;
  meta?: string;
  progress?: number;
  open?: () => void;
  disabled?: boolean;
  columns: number;
  shape?: "poster" | "square";
  accessibilityLabel?: string;
  actions?: () => PosterAction[];
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState<PosterAction[] | null>(null);
  const metrics = themeMetrics(theme);
  return (
    <View style={{ width: `${100 / columns}%`, padding: metrics.gap / 2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? (meta ? `${title}, ${meta}` : title)}
        accessibilityValue={accessibilityLabel ? { text: title } : undefined}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={open ?? (actions ? () => setMenu(actions()) : undefined)}
        onLongPress={actions ? () => setMenu(actions()) : undefined}
        accessibilityActions={actions ? [{ name: "longpress", label: "More actions" }] : undefined}
        onAccessibilityAction={(event) => {
          if (actions && event.nativeEvent.actionName === "longpress") setMenu(actions());
        }}
        onFocus={() => setFocused(true)}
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
            overflow: "hidden",
            justifyContent: "center",
            boxShadow: focused
              ? `0 18px 36px -14px #000000cc, 0 0 0 2px ${palette.accent}`
              : "0 10px 24px -12px #0000008c",
          }}
        >
          {artwork ? (
            <ArtworkImage api={api} artwork={artwork} style={{ height: "100%" }} />
          ) : (
            <Text
              style={[textStyles.small, { color: palette.muted, textAlign: "center", padding: 12 }]}
              numberOfLines={4}
            >
              {title}
            </Text>
          )}
          {progress !== undefined && progress > 0 && (
            <View
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                height: 3,
                backgroundColor: palette.scrim,
              }}
            >
              <View
                style={{
                  width: `${Math.min(100, progress * 100)}%`,
                  height: "100%",
                  backgroundColor: palette.accent,
                }}
              />
            </View>
          )}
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
        {meta && (
          <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
            {meta}
          </Text>
        )}
      </Pressable>
      {children}
      {menu && (
        <ThemedModal title={title} close={() => setMenu(null)}>
          {menu.map((entry) => (
            <Button
              key={entry.title}
              title={entry.title}
              disabled={entry.disabled}
              action={() => {
                setMenu(null);
                entry.action();
              }}
            />
          ))}
        </ThemedModal>
      )}
    </View>
  );
}

export function MediaHero({
  api,
  artwork,
  title,
  meta,
  overview,
  shape = "poster",
  children,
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
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const metrics = themeMetrics(theme);
  const backdrop = theme.layout.backdrops && !!artwork?.backdrop_fingerprint;
  const posterWidth = Platform.isTV ? 150 : width < 600 ? 96 : 140;
  return (
    <View
      style={{
        borderRadius: metrics.panelRadius,
        overflow: "hidden",
        marginVertical: metrics.gap / 2,
        backgroundColor: palette.surface,
        borderWidth: 1,
        borderColor: palette.hairline,
        minHeight: backdrop ? (Platform.isTV ? 320 : 280) : undefined,
        justifyContent: "flex-end",
      }}
    >
      {backdrop && (
        <>
          <ArtworkImage api={api} artwork={artwork!} variant="backdrop" style={artworkFill} />
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundImage: `linear-gradient(90deg, ${palette.shade} 0%, ${palette.scrim} 48%, ${palette.clear} 100%)`,
            }}
          />
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundImage: `linear-gradient(0deg, ${palette.surface} 0%, ${palette.clear} 55%)`,
            }}
          />
        </>
      )}
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          gap: Platform.isTV ? 28 : 18,
          padding: Platform.isTV ? 28 : metrics.padding,
        }}
      >
        {artwork && (
          <ArtworkImage
            api={api}
            artwork={artwork}
            style={{
              width: posterWidth,
              height: shape === "square" ? posterWidth : posterWidth * 1.5,
              borderRadius: metrics.radius,
              borderWidth: 1,
              borderColor: palette.hairlineStrong,
            }}
          />
        )}
        <View style={{ flex: 1, minWidth: 0, gap: 10 }}>
          <Text accessibilityRole="header" numberOfLines={3} style={textStyles.display}>
            {title}
          </Text>
          {meta && <Text style={[textStyles.label, { color: palette.text }]}>{meta}</Text>}
          {overview && (
            <Text
              numberOfLines={Platform.isTV ? 4 : 6}
              style={{ color: palette.text, opacity: 0.86 }}
            >
              {overview}
            </Text>
          )}
          {children}
        </View>
      </View>
    </View>
  );
}
