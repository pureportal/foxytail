import { useEffect, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import type { ActivityOverview, PlaybackRecord, components } from "@foxytail/contracts";
import { activity_history, activity_streams, auth_accounts, type Api } from "@foxytail/sdk";
import { serverHints, streamLabel } from "@foxytail/features";
import { Choice } from "../Choice";
import { Button, listEndPadding, useStyles } from "../controls";
import { Icon } from "../Icon";
import { usePalette } from "../palette";
import { Text } from "../ThemedText";
import { ActivityStream } from "./ActivityStream";

type Run = (work: () => Promise<void>) => Promise<void>;
type Account = components["schemas"]["Account"];

const STREAMS_INTERVAL_MS = 5_000;
const HISTORY_INTERVAL_MS = 30_000;
const HISTORY_PAGE = 50;

function mergeLatest(current: PlaybackRecord[] | null, page: PlaybackRecord[]) {
  const oldest = page.at(-1)?.started_at;
  if (!current || !oldest) return page;
  const fresh = new Set(page.map((record) => record.id));
  return [
    ...page,
    ...current.filter((record) => record.started_at < oldest && !fresh.has(record.id)),
  ];
}

function percent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function outcome(record: PlaybackRecord) {
  if (record.live) return "Watching";
  if (record.completed) return "Finished";
  return record.duration ? `Stopped at ${percent(record.position / record.duration)}` : "Stopped";
}

function ServerSummary({ server }: { server: ActivityOverview["server"] }) {
  const styles = useStyles();
  const palette = usePalette();
  const parts = [
    server.cpu != null ? `CPU ${percent(server.cpu)}` : null,
    server.load != null ? `Load ${server.load.toFixed(2)} / ${server.cores} cores` : null,
    server.memory_used != null && server.memory_total
      ? `Memory ${percent(server.memory_used / server.memory_total)}`
      : null,
  ].filter(Boolean);
  const hints = serverHints(server);
  if (!parts.length && !hints.length) return null;
  return (
    <View style={[styles.row, { gap: 8 }]}>
      <Icon name="server" size={16} color={palette.muted} />
      <Text style={styles.muted}>{parts.join(" · ")}</Text>
      {hints.map((hint) => (
        <View key={hint.code} style={[styles.row, { gap: 6 }]}>
          <Icon name="warning" size={16} color={palette.danger} />
          <Text style={[styles.text, { color: palette.danger }]}>{hint.label}</Text>
        </View>
      ))}
    </View>
  );
}

function HistoryRow({ record }: { record: PlaybackRecord }) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const dropped = record.frames ? record.dropped_frames / record.frames : 0;
  const problems = [
    record.stalls ? `Waited ${record.stalls}×` : null,
    dropped >= 0.01 ? `${percent(dropped)} frames dropped` : null,
  ].filter(Boolean);
  const started = new Date(record.started_at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <View
      focusable={Platform.isTV}
      accessible
      accessibilityLabel={`${record.title}, ${outcome(record)}, ${started}`}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.item, { gap: 2 }, focused && styles.focused]}
    >
      <Text style={styles.label}>{record.title}</Text>
      {record.context && <Text style={styles.muted}>{record.context}</Text>}
      <Text style={styles.muted}>{`${record.viewers.join(", ")} · ${record.device_name}`}</Text>
      <Text style={styles.muted}>{`${started} · ${streamLabel(record.mode)}`}</Text>
      <Text style={[styles.text, record.completed && { color: palette.accent }]}>
        {[outcome(record), ...problems].join(" · ")}
      </Text>
    </View>
  );
}

export function ActivitySettings({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [overview, setOverview] = useState<ActivityOverview | null>(null);
  const [history, setHistory] = useState<PlaybackRecord[] | null>(null);
  const [more, setMore] = useState<boolean | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [account, setAccount] = useState("");
  const [loadingOlder, setLoadingOlder] = useState(false);

  useEffect(() => {
    let active = true;
    void run(async () => {
      const next = await auth_accounts(api);
      if (active) setAccounts(next);
    });
    return () => {
      active = false;
    };
  }, [api, run]);

  useEffect(() => {
    let active = true;
    const refresh = () =>
      run(async () => {
        const next = await activity_streams(api);
        if (active) setOverview(next);
      });
    void refresh();
    const timer = setInterval(() => void refresh(), STREAMS_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, run]);

  useEffect(() => {
    let active = true;
    setHistory(null);
    setMore(null);
    const refresh = () =>
      run(async () => {
        const page = await activity_history(api, account ? { account } : {});
        if (!active) return;
        setHistory((current) => mergeLatest(current, page));
        setMore((current) => current ?? page.length === HISTORY_PAGE);
      });
    void refresh();
    const timer = setInterval(() => void refresh(), HISTORY_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, run, account]);

  const older = () => {
    const oldest = history?.at(-1)?.started_at;
    if (!oldest) return;
    setLoadingOlder(true);
    void run(async () => {
      try {
        const page = await activity_history(api, {
          before: oldest,
          ...(account ? { account } : {}),
        });
        setHistory((current) => [...(current ?? []), ...page]);
        setMore(page.length === HISTORY_PAGE);
      } finally {
        setLoadingOlder(false);
      }
    });
  };

  return (
    <ScrollView contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}>
      <Text accessibilityRole="header" style={styles.section}>
        Now playing
      </Text>
      {overview && <ServerSummary server={overview.server} />}
      {overview && overview.streams.length === 0 && (
        <Text style={styles.muted}>Nothing playing.</Text>
      )}
      {overview?.streams.map((stream) => (
        <ActivityStream key={stream.record.id} stream={stream} server={overview.server} />
      ))}
      <View style={[styles.row, { justifyContent: "space-between", gap: 8 }]}>
        <Text accessibilityRole="header" style={styles.section}>
          History
        </Text>
        <Choice
          label="Viewer"
          chip
          options={[
            { id: "", label: "Everyone" },
            ...accounts.map((entry) => ({ id: entry.id, label: entry.name })),
          ]}
          value={account}
          change={setAccount}
        />
      </View>
      {history && history.length === 0 && <Text style={styles.muted}>Nothing watched yet.</Text>}
      {history?.map((record) => (
        <HistoryRow key={record.id} record={record} />
      ))}
      {more && (
        <View style={styles.row}>
          <Button title="Load more" busy={loadingOlder} action={older} />
        </View>
      )}
    </ScrollView>
  );
}
