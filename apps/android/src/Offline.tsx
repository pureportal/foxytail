import { showDialog } from "./ConfirmDialog";
import { useMemo, useState } from "react";
import { FlatList, Image, Platform, StyleSheet, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import {
  formatBytes,
  offlineEntryDetail,
  offlineEntryLabel,
  offlineError,
  offlineGroups,
  offlineQualityLabels,
  offlineStateLabels,
  offlineTransfer,
  type OfflineEntry,
  type OfflineGroup,
  type OfflineLibrary,
  type OfflineQuality,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { Button, Check, pageScroll, useStyles } from "./controls";
import { Choice } from "./Choice";
import { ThemedModal } from "./ThemedModal";
import { useOfflineSnapshot } from "./offline/OfflineContext";
import Media from "./specs/NativeMedia";

const transferring = new Set(["preparing", "waiting", "downloading"]);

function status(entry: OfflineEntry) {
  if (entry.outdated) return "Update available";
  if (entry.state === "failed") return offlineError(entry.error) ?? offlineStateLabels.failed;
  if (entry.state === "preparing")
    return `Preparing ${Math.round((entry.preparation ?? 0) * 100)}%`;
  if (entry.state === "waiting" && entry.error)
    return offlineError(entry.error) ?? offlineStateLabels.waiting;
  if (entry.state === "downloading") {
    const total = formatBytes(entry.size);
    return `${formatBytes(entry.received) ?? "0 MB"}${total ? ` of ${total}` : ""}`;
  }
  if (entry.state === "ready") {
    const size = formatBytes(entry.size);
    if (entry.progress?.watched) return size ? `Watched · ${size}` : "Watched";
    return size ?? offlineStateLabels.ready;
  }
  return offlineStateLabels[entry.state];
}

function confirm(title: string, message: string, action: string) {
  return new Promise<boolean>((resolve) =>
    showDialog(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: action, style: "destructive", onPress: () => resolve(true) },
    ]),
  );
}

function Progress({ value }: { value: number }) {
  const { theme } = useTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      style={{ height: 6, borderRadius: 3, backgroundColor: theme.colors.border, maxWidth: 360 }}
    >
      <View
        style={{
          width: `${Math.round(value * 100)}%`,
          height: 6,
          borderRadius: 3,
          backgroundColor: theme.colors.accent,
        }}
      />
    </View>
  );
}

function Entry({
  entry,
  queue,
  api,
  owner,
  library,
  run,
  titled,
}: {
  entry: OfflineEntry;
  queue: OfflineEntry[];
  api: Api | null;
  owner: string;
  library: OfflineLibrary;
  run: (work: () => Promise<void>) => Promise<void>;
  titled: boolean;
}) {
  const styles = useStyles();
  const local = useLocalStyles();
  const label = offlineEntryLabel(entry);
  const active = transferring.has(entry.state);
  return (
    <View style={[local.entry, !titled && local.untitled]}>
      <View style={{ flex: 1, minWidth: 200, gap: 4 }}>
        {titled && <Text style={[styles.text, { fontWeight: "600" }]}>{label}</Text>}
        <Text style={[styles.text, entry.state === "failed" ? local.failed : local.muted]}>
          {status(entry)}
        </Text>
        {active && <Progress value={offlineTransfer(entry)} />}
      </View>
      <View style={styles.row}>
        {entry.state === "ready" && (
          <Button
            primary
            title={entry.progress?.position && !entry.progress.watched ? "Resume" : "Play"}
            label={`Play ${label}`}
            action={() =>
              void run(() =>
                Media.offlinePlay(
                  JSON.stringify(queue.map((candidate) => candidate.item_id)),
                  Math.max(0, queue.indexOf(entry)),
                ),
              )
            }
          />
        )}
        {active && entry.state !== "preparing" && (
          <Button
            title="Pause"
            label={`Pause ${label}`}
            action={() => void run(() => library.pause(entry.item_id))}
          />
        )}
        {api && (entry.state === "paused" || entry.state === "failed" || entry.outdated) && (
          <Button
            title={entry.outdated ? "Update" : entry.state === "paused" ? "Resume" : "Retry"}
            label={`${entry.outdated ? "Update" : entry.state === "paused" ? "Resume" : "Retry"} ${label}`}
            action={() => void run(() => library.retry(api, owner, entry.item_id))}
          />
        )}
        <Button
          title="Delete"
          destructive
          label={`Delete ${label}`}
          action={() => void run(() => library.remove(api, owner, [entry.item_id]))}
        />
      </View>
    </View>
  );
}

function Group({
  group,
  ...props
}: {
  group: OfflineGroup;
  api: Api | null;
  owner: string;
  library: OfflineLibrary;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const local = useLocalStyles();
  const queue = group.entries.filter((entry) => entry.state === "ready");
  const artwork = group.entries.find((entry) => entry.artwork)?.artwork;
  const single = group.entries.length === 1 && group.kind !== "music";
  const detail = single
    ? [offlineEntryDetail(group.entries[0]!), formatBytes(group.size)].filter(Boolean).join(" · ")
    : `${group.entries.length} ${group.kind === "music" ? "tracks" : "episodes"} · ${formatBytes(group.size) ?? "0 MB"}`;
  return (
    <View style={[styles.item, { gap: 8 }]}>
      <View style={local.heading}>
        {artwork ? (
          <Image
            source={{ uri: artwork }}
            style={group.kind === "music" ? local.square : local.poster}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        <View style={{ flex: 1, minWidth: 160 }}>
          <Text style={[styles.text, local.title]}>{group.title}</Text>
          <Text style={[styles.text, local.muted]}>{detail}</Text>
        </View>
        {!single && (
          <Button
            title="Delete all"
            destructive
            label={`Delete ${group.title}`}
            action={() =>
              void props.run(async () => {
                if (
                  await confirm(
                    `Delete ${group.title}?`,
                    "These downloads will be removed from this device.",
                    "Delete",
                  )
                )
                  await props.library.remove(
                    props.api,
                    props.owner,
                    group.entries.map((entry) => entry.item_id),
                  );
              })
            }
          />
        )}
      </View>
      {group.entries.map((entry) => (
        <Entry key={entry.item_id} entry={entry} queue={queue} titled={!single} {...props} />
      ))}
    </View>
  );
}

export function Offline({
  library,
  owner,
  api,
  run,
  connect,
}: {
  library: OfflineLibrary;
  owner: string;
  api: Api | null;
  run: (work: () => Promise<void>) => Promise<void>;
  connect?: () => void;
}) {
  const styles = useStyles();
  const local = useLocalStyles();
  const snapshot = useOfflineSnapshot(library);
  const entries = snapshot.entries.filter((entry) => entry.owner === owner);
  const groups = offlineGroups(entries);
  const watched = entries.filter((entry) => entry.progress?.watched);
  const { settings, storage } = snapshot;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const change = (next: Partial<typeof settings>) =>
    void run(() => library.updateSettings({ ...settings, ...next }));
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      style={[pageScroll.style, { flex: 1 }]}
      data={groups}
      keyExtractor={(group) => group.key}
      ListHeaderComponent={
        <View style={styles.form}>
          {connect && <Button preferredFocus title="Connect to server" action={connect} />}
          <Text accessibilityRole="header" style={styles.heading}>
            Offline
          </Text>
          <View style={styles.row}>
            <Button
              icon="settings"
              title="Download settings"
              action={() => setSettingsOpen(true)}
            />
          </View>
          {settingsOpen && (
            <ThemedModal title="Download settings" close={() => setSettingsOpen(false)}>
              <Choice
                label="Video quality"
                options={Object.entries(offlineQualityLabels).map(([id, label]) => ({ id, label }))}
                value={settings.quality}
                change={(quality) => change({ quality: quality as OfflineQuality })}
              />
              <Check
                label="Download on Wi-Fi only"
                value={settings.wifi_only}
                change={(wifi_only) => change({ wifi_only })}
              />
              <Check
                label="Replace watched episodes with the next one"
                value={settings.smart_downloads}
                change={(smart_downloads) => change({ smart_downloads })}
              />
            </ThemedModal>
          )}
          <Text style={[styles.text, local.muted]}>
            {`${formatBytes(storage.used) ?? "0 MB"} used`}
            {storage.free !== null ? ` · ${formatBytes(storage.free)} free` : ""}
          </Text>
          {snapshot.error !== "" && (
            <Text accessibilityRole="alert" style={[styles.text, local.failed]}>
              {snapshot.error}
            </Text>
          )}
          {snapshot.loaded && !groups.length && (
            <Text style={[styles.text, local.muted]}>No downloads</Text>
          )}
        </View>
      }
      renderItem={({ item: group }) => (
        <Group group={group} api={api} owner={owner} library={library} run={run} />
      )}
      ListFooterComponent={
        <View style={styles.form}>
          {entries.length > 0 && (
            <View style={styles.row}>
              {watched.length > 0 && (
                <Button
                  title="Delete watched"
                  destructive
                  action={() =>
                    void run(() =>
                      library.remove(
                        api,
                        owner,
                        watched.map((entry) => entry.item_id),
                      ),
                    )
                  }
                />
              )}
              <Button
                title="Delete all downloads"
                destructive
                action={() =>
                  void run(async () => {
                    if (
                      await confirm(
                        "Delete all downloads?",
                        "Every downloaded title will be removed from this device.",
                        "Delete all",
                      )
                    )
                      await library.remove(
                        api,
                        owner,
                        entries.map((entry) => entry.item_id),
                      );
                  })
                }
              />
            </View>
          )}
        </View>
      }
    />
  );
}

function useLocalStyles() {
  const { theme } = useTheme();
  return useMemo(
    () =>
      StyleSheet.create({
        untitled: { borderTopWidth: 0, paddingTop: 0 },
        entry: {
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          paddingVertical: 8,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.colors.border,
        },
        heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
        title: { fontSize: Platform.isTV ? 24 : 18, fontWeight: "700" },
        muted: { color: theme.colors.muted },
        failed: { color: theme.colors.danger },
        poster: { width: 56, height: 84, borderRadius: themeMetrics(theme).radius },
        square: { width: 72, height: 72, borderRadius: themeMetrics(theme).radius },
      }),
    [theme],
  );
}
