import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import {
  formatBytes,
  languageName,
  releaseFacts,
  requestAge,
  requestDiscoverTarget,
  requestKindLabels,
  requestOrigin,
  requestRelease,
  resolutionLabel,
  skippedFileText,
  type RequestCommand,
  type RequestCommandKey,
} from "@foxytail/features";
import type { MediaRequest } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { useActionMenu, type MenuEntry } from "../ActionMenu";
import { ActionRow, Button } from "../controls";
import { useDiscover } from "../discover/DiscoverProvider";
import { DiscoverImage } from "../DiscoverImage";
import { Disclosure } from "../Disclosure";
import { Text } from "../ThemedText";
import { usePalette } from "../palette";
import { useTheme } from "../ThemeProvider";
import { textStyles } from "../typography";
import { RequestProgressView } from "./RequestProgress";

function scopeLabel(request: MediaRequest) {
  const scope = request.scope;
  if (scope.type === "season") return `Season ${scope.season}`;
  if (scope.type === "episode") return `Season ${scope.season}, episode ${scope.episode}`;
  if (scope.type === "absolute_episode") return `Absolute episode ${scope.episode}`;
  return null;
}

function Tag({ children, highlighted = false }: { children: string; highlighted?: boolean }) {
  const palette = usePalette();
  return (
    <Text
      style={[
        textStyles.small,
        {
          color: highlighted ? palette.accent : palette.muted,
          paddingHorizontal: 8,
          paddingVertical: 1,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: highlighted ? palette.accentBorder : palette.hairlineStrong,
          backgroundColor: highlighted ? palette.accentTint : undefined,
        },
      ]}
    >
      {children}
    </Text>
  );
}

export function RequestCard({
  api,
  request,
  commands,
  perform,
}: {
  api: Api;
  request: MediaRequest;
  commands: RequestCommand[];
  perform: (key: RequestCommandKey) => void;
}) {
  const palette = usePalette();
  const { openDiscovered } = useDiscover();
  const [focused, setFocused] = useState(false);
  const discovered = requestDiscoverTarget(request);
  const openDetails = discovered ? () => openDiscovered(discovered) : undefined;
  const menuEntries = (): MenuEntry[] => [
    ...(openDetails ? [{ title: "Details", icon: "info", action: openDetails } as const] : []),
    ...commands.map(({ key, label, icon, danger }) => ({
      title: label,
      icon,
      destructive: danger,
      action: () => perform(key),
    })),
  ];
  const { pressProps, menu } = useActionMenu(
    request.title,
    openDetails || commands.length ? menuEntries : undefined,
  );
  const { theme } = useTheme();
  const metrics = themeMetrics(theme);
  const closed = ["cancelled", "rejected"].includes(request.status);
  const download = request.download;
  const languages = (request.languages ?? []).map((code) => languageName(code) || code);
  const tags = [
    scopeLabel(request),
    request.resolution ? resolutionLabel(request.resolution) : null,
    languages.length ? languages.join(", ") : null,
  ].filter((tag): tag is string => Boolean(tag));
  const release = download?.releaseTitle
    ? [download.library, formatBytes(download.releaseSize), ...releaseFacts(download.traits)]
        .filter(Boolean)
        .join("  ·  ")
    : null;
  const skipped = download?.skipped ?? [];
  const upcoming = requestRelease(request);
  const meta = [
    requestOrigin(request),
    requestKindLabels[request.kind],
    `Updated ${requestAge(request.updatedAt)}`,
  ]
    .filter(Boolean)
    .join("  ·  ");
  const poster = Platform.isTV ? 64 : 76;
  return (
    <View
      style={{
        gap: 12,
        padding: metrics.padding,
        marginVertical: 6,
        borderRadius: metrics.panelRadius,
        borderWidth: 1,
        borderColor: palette.hairline,
        backgroundColor: palette.surface,
        opacity: closed ? 0.6 : 1,
      }}
    >
      <Pressable
        accessibilityRole={openDetails ? "button" : undefined}
        accessibilityLabel={openDetails ? `Details for ${request.title}` : undefined}
        focusable={Boolean(openDetails)}
        onPress={openDetails}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        {...pressProps}
        style={{
          flexDirection: "row",
          gap: 14,
          borderRadius: metrics.radius,
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineWidth: focused ? 2 : 0,
          outlineOffset: 6,
        }}
      >
        <View
          style={{
            width: poster,
            height: poster * 1.5,
            borderRadius: metrics.radius,
            overflow: "hidden",
            backgroundColor: palette.raised,
          }}
        >
          <DiscoverImage
            api={api}
            file={request.poster}
            size="w185"
            style={{ width: "100%", height: "100%" }}
          />
        </View>
        <View style={{ flex: 1, gap: 8, minWidth: 0 }}>
          <Text numberOfLines={2} style={[textStyles.section, { color: palette.text }]}>
            {request.title}
            {request.year ? <Text style={{ color: palette.muted }}> ({request.year})</Text> : null}
          </Text>
          {(tags.length > 0 || upcoming) && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {upcoming && <Tag highlighted>{upcoming.label}</Tag>}
              {tags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
            </View>
          )}
          <RequestProgressView request={request} />
          {request.episodeSummary && (
            <Text style={[textStyles.small, { color: palette.muted }]}>
              {request.episodeSummary.available} of {request.episodeSummary.total} episodes
            </Text>
          )}
          {release && (
            <Text numberOfLines={2} style={[textStyles.small, { color: palette.muted }]}>
              {release}
            </Text>
          )}
          <Text numberOfLines={2} style={[textStyles.small, { color: palette.muted }]}>
            {meta}
          </Text>
        </View>
      </Pressable>
      {skipped.length > 0 && (
        <Disclosure
          label={`${skipped.length} files skipped`}
          summary={
            <Text style={[textStyles.small, { flex: 1, color: palette.text }]}>
              {skipped.length} files skipped
            </Text>
          }
        >
          {skipped.map((file) => (
            <View key={file.path} style={{ gap: 1 }}>
              <Text numberOfLines={2} style={[textStyles.small, { color: palette.text }]}>
                {file.path}
              </Text>
              <Text style={[textStyles.small, { color: palette.muted }]}>
                {skippedFileText[file.reason] ?? file.reason}
              </Text>
            </View>
          ))}
        </Disclosure>
      )}
      <ActionRow>
        {commands.map(({ key, label, primary, danger }) => (
          <Button
            key={key}
            title={label}
            primary={primary}
            destructive={danger}
            action={() => perform(key)}
          />
        ))}
      </ActionRow>
      {menu}
    </View>
  );
}
