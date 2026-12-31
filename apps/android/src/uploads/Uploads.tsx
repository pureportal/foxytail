import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScrollView, View } from "react-native";
import type { DiscoverItem, Identity, UploadTarget } from "@foxytail/contracts";
import {
  UploadQueue,
  formatBytes,
  message,
  uploadProgress,
  uploadRemaining,
  type UploadEntry,
  type UploadFile,
} from "@foxytail/features";
import { ApiError, discover_titles, type Api } from "@foxytail/sdk";
import { Button, Field, IconButton, useStyles } from "../controls";
import { ProgressBar } from "../ProgressBar";
import { SettingsApproval } from "../SettingsApproval";
import { ErrorNotice } from "../Notices";
import { Text } from "../ThemedText";
import { ThemedModal } from "../ThemedModal";
import Media from "../specs/NativeMedia";

type VideoKind = "movie" | "series" | "anime" | "adult" | "hentai";
type BookKind = "book" | "children" | "comic" | "manga";
type Kind = VideoKind | BookKind;

const kindOptions: { kind: Kind; label: string; restricted?: boolean }[] = [
  { kind: "movie", label: "Movie" },
  { kind: "series", label: "Series" },
  { kind: "anime", label: "Anime" },
  { kind: "book", label: "Book" },
  { kind: "children", label: "Children's book" },
  { kind: "comic", label: "Comic" },
  { kind: "manga", label: "Manga" },
  { kind: "adult", label: "Adult", restricted: true },
  { kind: "hentai", label: "Hentai", restricted: true },
];

const isBook = (kind: Kind): kind is BookKind =>
  kind === "book" || kind === "children" || kind === "comic" || kind === "manga";

function uploadTarget(kind: VideoKind, item: DiscoverItem): UploadTarget {
  return {
    type: "title",
    tmdbId: item.id,
    protected: kind === "adult" || kind === "hentai",
    kind:
      item.entity === "movie"
        ? "movie"
        : kind === "series" || kind === "adult"
          ? "series"
          : "anime",
  };
}

type PickedDocument = {
  uri: string;
  name: string;
  size: number;
  modified: number;
};

async function pickFiles(kind: "video" | "book"): Promise<UploadFile[]> {
  const picked = await Media.pickUploadFiles(kind);
  if (!picked) return [];
  return (JSON.parse(picked) as PickedDocument[]).map((document) => ({
    name: document.name,
    size: document.size,
    lastModified: document.modified,
    slice: (start, end) => ({ document: document.uri, offset: start, size: end - start }),
  }));
}

function remaining(seconds: number) {
  if (seconds < 60) return "under a minute left";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min left`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
}

function status(entry: UploadEntry) {
  switch (entry.state) {
    case "sending": {
      const percentage = `${Math.floor(uploadProgress(entry) * 100)}%`;
      if (entry.error === "connection_retrying") return `${percentage} · ${message(entry.error)}`;
      const left = uploadRemaining(entry);
      return [
        percentage,
        entry.rate > 0 ? `${formatBytes(entry.rate)}/s` : null,
        left === null ? null : remaining(left),
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "waiting":
      return "Waiting";
    case "paused":
      return entry.attached
        ? message(entry.error ?? "connection_lost")
        : "Choose the file again to resume";
    case "queued":
    case "importing":
      return "Adding to the library…";
    case "imported":
      return "Added";
    default:
      return entry.error ? message(entry.error) : "Stopped";
  }
}

function EpisodeAnswer({
  queue,
  entry,
  run,
}: {
  queue: UploadQueue;
  entry: UploadEntry;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [season, setSeason] = useState("1");
  const [episode, setEpisode] = useState("");
  const valid = /^\d{1,5}$/.test(season) && /^[1-9]\d{0,5}$/.test(episode);
  return (
    <View style={styles.row}>
      <Field label="Season" value={season} keyboardType="number-pad" onChangeText={setSeason} />
      <Field label="Episode" value={episode} keyboardType="number-pad" onChangeText={setEpisode} />
      <Button
        primary
        title="Add"
        disabled={!valid}
        action={() => void run(() => queue.answer(entry.id, Number(season), Number(episode)))}
      />
    </View>
  );
}

function UploadRow({
  queue,
  entry,
  run,
}: {
  queue: UploadQueue;
  entry: UploadEntry;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const finished = entry.state === "imported";
  const cancellable = ["sending", "waiting", "paused", "needs_attention", "failed"].includes(
    entry.state,
  );
  const reattach = () =>
    void run(async () => {
      const [file] = await pickFiles(isVideoName(entry.name) ? "video" : "book");
      if (file && !queue.attach(entry.id, file)) throw new Error(`Choose ${entry.name} to resume.`);
    });
  return (
    <View style={styles.item}>
      <Text style={styles.label}>{entry.title}</Text>
      {entry.title !== entry.name && <Text style={styles.muted}>{entry.name}</Text>}
      <View style={finished && { opacity: 0 }}>
        <ProgressBar value={uploadProgress(entry)} />
      </View>
      <Text accessibilityLiveRegion="polite" style={styles.muted}>
        {status(entry)}
      </Text>
      {entry.state === "needs_attention" && entry.error === "episode_required" && (
        <EpisodeAnswer queue={queue} entry={entry} run={run} />
      )}
      <View style={styles.actions}>
        {cancellable && (
          <Button
            title="Cancel"
            icon="close"
            action={() => void run(() => queue.cancel(entry.id))}
          />
        )}
        {entry.state === "paused" && !entry.attached && <Button title="Resume" action={reattach} />}
        {entry.attached && ["paused", "failed"].includes(entry.state) && (
          <Button title="Resume" action={() => queue.retry(entry.id)} />
        )}
        {finished && <Button title="Dismiss" icon="check" action={() => queue.dismiss(entry.id)} />}
      </View>
    </View>
  );
}

function isVideoName(name: string) {
  return /\.(mkv|mp4|m4v|avi|mov|webm|wmv|m2ts|ts|mpg|mpeg)$/i.test(name);
}

function TitlePicker({
  api,
  kind,
  choose,
}: {
  api: Api;
  kind: VideoKind;
  choose: (item: DiscoverItem) => void;
}) {
  const styles = useStyles();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{
    query: string;
    items: DiscoverItem[];
  } | null>(null);
  const [error, setError] = useState("");
  const text = query.trim();
  useEffect(() => {
    if (!text) return;
    let active = true;
    const timer = setTimeout(() => {
      discover_titles(api, { kind, query: text })
        .then((page) => {
          if (!active) return;
          setError("");
          setFound({ query: text, items: page.items.slice(0, 12) });
        })
        .catch((failure: unknown) => active && setError(message(failure)));
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, kind, text]);
  const items = text && found?.query === text ? found.items : null;
  return (
    <View style={styles.form}>
      <Field label="Title" value={query} autoFocus onChangeText={setQuery} />
      {error !== "" && <ErrorNotice message={error} />}
      {text !== "" && !items && error === "" && <Text style={styles.muted}>Searching…</Text>}
      {items?.length === 0 && <Text style={styles.muted}>No matches</Text>}
      {items?.map((item) => (
        <Button
          key={`${item.entity}:${item.id}`}
          title={item.year ? `${item.title} (${item.year})` : item.title}
          action={() => choose(item)}
        />
      ))}
    </View>
  );
}

function UploadFlow({
  api,
  identity,
  send,
}: {
  api: Api;
  identity: Identity;
  send: (kind: "video" | "book", target: UploadTarget, title: string) => void;
}) {
  const styles = useStyles();
  const [kind, setKind] = useState<Kind | null>(null);
  const [item, setItem] = useState<DiscoverItem | null>(null);
  const option = kindOptions.find((entry) => entry.kind === kind);
  if (!kind || !option)
    return (
      <View style={styles.row}>
        {kindOptions
          .filter((entry) => !entry.restricted || (identity.adult && identity.unlocked))
          .map((entry) => (
            <Button key={entry.kind} title={entry.label} action={() => setKind(entry.kind)} />
          ))}
      </View>
    );
  const title = item ? (item.year ? `${item.title} (${item.year})` : item.title) : option.label;
  return (
    <View style={styles.form}>
      <Button title="Back" icon="back" action={() => (item ? setItem(null) : setKind(null))} />
      <Text style={styles.heading}>{title}</Text>
      {isBook(kind) ? (
        <Button
          primary
          title="Choose files"
          action={() => send("book", { type: "book", category: kind }, option.label)}
        />
      ) : item ? (
        <Button
          primary
          title="Choose files"
          action={() => send("video", uploadTarget(kind, item), title)}
        />
      ) : (
        <TitlePicker api={api} kind={kind} choose={setItem} />
      )}
    </View>
  );
}

export function Uploads({
  api,
  identity,
  run,
  approve,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  approve: (secret: { pin: string }) => Promise<void>;
}) {
  const styles = useStyles();
  const queue = useMemo(() => new UploadQueue(api, null), [api]);
  const entries = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [blocked, setBlocked] = useState<{
    files: UploadFile[];
    target: UploadTarget;
    title: string;
  } | null>(null);
  useEffect(() => {
    void run(() => queue.sync());
    return () => queue.stop();
  }, [queue, run]);
  const add = async (files: UploadFile[], target: UploadTarget, title: string) => {
    for (const [index, file] of files.entries()) {
      try {
        await queue.add(file, target, title);
      } catch (error) {
        if (error instanceof ApiError && error.code === "approval_required") {
          setBlocked({ files: files.slice(index), target, title });
          return;
        }
        throw error;
      }
    }
    setAdding(false);
  };
  const active = entries.filter((entry) => entry.state !== "imported").length;
  return (
    <>
      <IconButton
        icon="upload"
        label={active ? `Uploads (${active})` : "Upload"}
        active={active > 0}
        count={active}
        action={() => setOpen(true)}
      />
      {open && (
        <ThemedModal title="Upload" steady="compact" close={() => setOpen(false)}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.form}
            keyboardShouldPersistTaps="handled"
          >
            {blocked ? (
              <SettingsApproval
                identity={identity}
                run={run}
                approve={async (secret) => {
                  await approve(secret);
                  const pending = blocked;
                  setBlocked(null);
                  await add(pending.files, pending.target, pending.title);
                }}
              />
            ) : adding ? (
              <UploadFlow
                api={api}
                identity={identity}
                send={(kind, target, title) =>
                  void run(async () => {
                    const files = await pickFiles(kind);
                    if (files.length) await add(files, target, title);
                  })
                }
              />
            ) : (
              <Button primary title="Add files" icon="plus" action={() => setAdding(true)} />
            )}
            {entries.map((entry) => (
              <UploadRow key={entry.id} queue={queue} entry={entry} run={run} />
            ))}
          </ScrollView>
        </ThemedModal>
      )}
    </>
  );
}
