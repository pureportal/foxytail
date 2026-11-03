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
import { ArtworkImage } from "./ArtworkImage";
import { useTheme } from "./ThemeProvider";
import { ThemedModal } from "./ThemedModal";
import { Button } from "./controls";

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
  const preferredWidth = themeMetrics(theme).posterWidth * Math.max(1, fontScale);
  const posterWidth =
    Platform.isTV && available
      ? Math.min(
          preferredWidth,
          Math.max(128, (available.height - 96 * fontScale) * (shape === "square" ? 1 : 2 / 3)),
        )
      : preferredWidth;
  const columns = Math.max(
    minimumColumns,
    Platform.isTV ? Math.ceil(contentWidth / posterWidth) : Math.floor(contentWidth / posterWidth),
  );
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
  open: () => void;
  disabled?: boolean;
  columns: number;
  shape?: "poster" | "square";
  accessibilityLabel?: string;
  actions?: () => PosterAction[];
  children?: ReactNode;
}) {
  const { theme } = useTheme();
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
        onPress={open}
        onLongPress={actions ? () => setMenu(actions()) : undefined}
        accessibilityActions={actions ? [{ name: "longpress", label: "More actions" }] : undefined}
        onAccessibilityAction={(event) => {
          if (actions && event.nativeEvent.actionName === "longpress") setMenu(actions());
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          borderWidth: 2,
          borderColor: focused ? theme.colors.accent : "transparent",
          borderRadius: metrics.radius,
          padding: 3,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        })}
      >
        <View
          style={{
            aspectRatio: shape === "square" ? 1 : 2 / 3,
            borderRadius: metrics.radius,
            backgroundColor: theme.colors.surface,
            overflow: "hidden",
            justifyContent: "center",
          }}
        >
          {artwork ? (
            <ArtworkImage api={api} artwork={artwork} style={{ height: "100%" }} />
          ) : (
            <Text
              style={{ color: theme.colors.muted, textAlign: "center", padding: 12 }}
              numberOfLines={4}
            >
              {title}
            </Text>
          )}
        </View>
        <Text
          numberOfLines={2}
          style={{
            fontWeight: "600",
            marginTop: 10,
            fontSize: Platform.isTV ? 18 : 16,
            lineHeight: 24,
          }}
        >
          {title}
        </Text>
        {meta && (
          <Text style={{ color: theme.colors.muted, fontSize: 14, lineHeight: 20 }}>{meta}</Text>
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
  overview,
  shape = "poster",
  children,
}: {
  api: Api;
  artwork?: ArtworkRef | null;
  title: string;
  overview?: string;
  shape?: "poster" | "square";
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  const metrics = themeMetrics(theme);
  return (
    <View
      style={{
        backgroundColor: theme.colors.surface,
        borderRadius: metrics.panelRadius,
        overflow: "hidden",
        marginVertical: metrics.gap,
      }}
    >
      {theme.layout.backdrops && artwork?.backdrop_fingerprint && (
        <ArtworkImage
          api={api}
          artwork={artwork}
          variant="backdrop"
          style={{ height: undefined, aspectRatio: 16 / 7 }}
        />
      )}
      <View style={{ padding: metrics.padding, gap: 16 }}>
        <View style={{ flexDirection: "row", gap: 20, alignItems: "center" }}>
          {artwork && (
            <ArtworkImage
              api={api}
              artwork={artwork}
              style={{
                width: 96,
                height: shape === "square" ? 96 : 144,
                borderRadius: metrics.radius,
              }}
            />
          )}
          <Text
            accessibilityRole="header"
            style={{ flex: 1, fontSize: 28, lineHeight: 34, fontWeight: "700" }}
          >
            {title}
          </Text>
        </View>
        {overview && <Text style={{ color: theme.colors.muted }}>{overview}</Text>}
        {children}
      </View>
    </View>
  );
}
