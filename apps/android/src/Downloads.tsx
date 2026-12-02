import { showDialog } from "./ConfirmDialog";
import { Text } from "./ThemedText";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, FlatList, View, Platform } from "react-native";
import {
  downloader_reconnect,
  downloader_settings,
  downloads_action,
  downloads_list,
  catalog_libraries,
  requests_list,
  requests_transition,
  download_submission_cancel,
  type Api,
} from "@foxytail/sdk";
import { downloadSpeed, downloadsRemaining } from "@foxytail/features";
import type {
  Download,
  DownloadQueue,
  Library,
  MediaRequest,
  components,
} from "@foxytail/contracts";
import { Button, pageScroll, IconButton, useStyles } from "./controls";
import { PageHeading } from "./PageHeading";
import { DownloadRow } from "./DownloadRow";
import { DownloaderStatus } from "./DownloaderStatus";
import { DownloadSpace } from "./DownloadSpace";
import { ImportReview } from "./ImportReview";
import { NzbUpload, type NzbSelection } from "./NzbUpload";
import { SubmissionRow } from "./SubmissionRow";
import { useListMemory } from "./useListMemory";
import { usePullToRefresh } from "./usePullToRefresh";

type Row =
  | { type: "heading"; id: string; title: string }
  | { type: "submission"; id: string; value: components["schemas"]["SubmissionStatus"] }
  | { type: "download"; id: string; value: Download; history: boolean };

export function Downloads({
  api,
  run,
  selection,
  configure,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  selection: NzbSelection;
  configure: () => void;
}) {
  const styles = useStyles();
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [requests, setRequests] = useState<MediaRequest[]>([]);
  const [downloads, setDownloads] = useState<DownloadQueue>({
    queue: [],
    history: [],
    submissions: [],
  });
  const [settings, setSettings] = useState<components["schemas"]["DownloaderSettings"] | null>(
    null,
  );
  const [queueLoaded, setQueueLoaded] = useState(false);
  const configured = settings != null && settings.state !== "unconfigured";
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Download | null>(null);
  const [uploading, setUploading] = useState(false);
  const nzbPending = Boolean(selection.file) || selection.pendingUnlock;
  useEffect(() => {
    if (nzbPending) setUploading(true);
  }, [nzbPending]);
  const memory = useListMemory<Row>("downloads");
  const generation = useRef(0);
  const changing = useRef(false);
  const refresh = useCallback(async () => {
    const current = generation.current;
    const [downloads, requests, libraries, settings] = await Promise.all([
      downloads_list(api),
      requests_list(api),
      catalog_libraries(api),
      downloader_settings(api),
    ]);
    if (current !== generation.current) return;
    setSettings(settings);
    setDownloads(downloads);
    setQueueLoaded(true);
    setRequests(requests);
    setLibraries(libraries.filter((library) => library.managed && library.available));
  }, [api]);
  useEffect(() => {
    generation.current++;
    setDownloads({ queue: [], history: [], submissions: [] });
    setQueueLoaded(false);
    setReview(null);
    let polling = false;
    const poll = () => {
      if (polling || changing.current || AppState.currentState !== "active") return;
      polling = true;
      void run(async () => {
        try {
          await refresh();
        } finally {
          polling = false;
        }
      });
    };
    poll();
    const timer = setInterval(poll, 5000);
    return () => {
      clearInterval(timer);
      generation.current++;
    };
  }, [refresh, run]);
  function change(work: () => Promise<unknown>) {
    if (changing.current) return;
    const current = generation.current;
    changing.current = true;
    setBusy(true);
    void run(async () => {
      try {
        await work();
        if (current === generation.current) await refresh();
      } finally {
        changing.current = false;
        if (current === generation.current) setBusy(false);
      }
    });
  }
  function action(download: Download, action: "pause" | "resume" | "cancel" | "retry") {
    const current = generation.current;
    const perform = () => {
      if (current !== generation.current) return;
      change(() => downloads_action(api, { action, download_id: download.download_id }));
    };
    if (action === "cancel")
      showDialog("Cancel download?", undefined, [
        { text: "Keep download", style: "cancel" },
        { text: "Cancel download", style: "destructive", onPress: perform },
      ]);
    else perform();
  }
  function targets(download: Download) {
    const request = requests.find((request) => request.id === download.request_id);
    return libraries.filter(
      (library) =>
        Boolean(request && library.kinds.includes(request.kind)) &&
        (!library.protected || Boolean(request?.protected)),
    );
  }
  const pullRefresh = usePullToRefresh(run, refresh);
  if (review)
    return (
      <ImportReview
        key={review.download_id}
        api={api}
        download={review.download_id}
        libraries={targets(review)}
        run={run}
        close={() => setReview(null)}
        changed={refresh}
      />
    );
  const rows: Row[] = [];
  if (downloads.submissions.length || downloads.queue.length)
    rows.push({ type: "heading", id: "queue", title: "Queue" });
  rows.push(
    ...downloads.submissions.map((value): Row => ({
      type: "submission",
      id: value.acquisition_id,
      value,
    })),
    ...downloads.queue.map((value): Row => ({
      type: "download",
      id: value.download_id,
      value,
      history: false,
    })),
  );
  if (downloads.history.length) rows.push({ type: "heading", id: "history", title: "History" });
  rows.push(
    ...downloads.history.map((value): Row => ({
      type: "download",
      id: value.download_id,
      value,
      history: true,
    })),
  );
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      {...memory.listProps}
      refreshControl={pullRefresh}
      data={rows}
      keyExtractor={(row) => `${row.type}:${row.id}`}
      ListHeaderComponent={
        <View style={styles.form}>
          <PageHeading title="Downloads">
            {configured && requests.some((request) => request.status === "monitoring") && (
              <Button
                icon="download"
                title="Upload NZB"
                disabled={busy}
                action={() => setUploading(true)}
              />
            )}
            {configured && (
              <IconButton
                icon="refresh"
                label="Refresh downloads"
                disabled={busy}
                action={() => void run(refresh)}
              />
            )}
          </PageHeading>
          {!queueLoaded && (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              Loading downloads...
            </Text>
          )}
          {settings && (
            <DownloaderStatus
              settings={settings}
              speed={downloadSpeed(downloads.queue)}
              remaining={downloadsRemaining(downloads.queue)}
              busy={busy}
              reconnect={() => change(() => downloader_reconnect(api))}
            />
          )}
          {settings?.state === "unconfigured" && (
            <View style={styles.row}>
              <Button primary icon="settings" title="Set up downloader" action={configure} />
            </View>
          )}
          {downloads.space && <DownloadSpace space={downloads.space} />}
          {uploading && (
            <NzbUpload
              api={api}
              requests={requests}
              busy={busy}
              run={run}
              changed={refresh}
              selection={selection}
              close={() => setUploading(false)}
            />
          )}
        </View>
      }
      ListEmptyComponent={
        queueLoaded && settings?.state !== "unconfigured" ? (
          <Text style={styles.text}>No downloads.</Text>
        ) : undefined
      }
      renderItem={({ item }) =>
        item.type === "heading" ? (
          <Text accessibilityRole="header" style={[styles.section, { marginTop: 12 }]}>
            {item.title}
          </Text>
        ) : item.type === "submission" ? (
          <SubmissionRow
            api={api}
            submission={item.value}
            request={requests.find((request) => request.id === item.value.request_id)}
            busy={busy}
            resume={() =>
              change(() =>
                requests_transition(api, { id: item.value.request_id }, { status: "monitoring" }),
              )
            }
            cancel={() =>
              change(() => download_submission_cancel(api, { id: item.value.acquisition_id }))
            }
            cancelRequest={() =>
              change(() =>
                requests_transition(api, { id: item.value.request_id }, { status: "cancelled" }),
              )
            }
          />
        ) : (
          <DownloadRow
            api={api}
            download={item.value}
            request={requests.find((request) => request.id === item.value.request_id)}
            history={item.history}
            libraries={targets(item.value)}
            busy={busy}
            action={(actionName) => action(item.value, actionName)}
            review={() => {
              memory.remember(item.value.download_id);
              setReview(item.value);
            }}
            reviewFocus={memory.focusProps(item.value.download_id)}
            importFile={() =>
              change(() =>
                downloads_action(api, { action: "import", download_id: item.value.download_id }),
              )
            }
          />
        )
      }
    />
  );
}
