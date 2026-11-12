import { isDownloader } from "@foxytail/features";
import { Text } from "./ThemedText";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, FlatList, View } from "react-native";
import {
  ApiError,
  integrations_action,
  integrations_list,
  integrations_queue,
  catalog_libraries,
  requests_list,
  requests_transition,
  download_submission_cancel,
  type Api,
} from "@foxytail/sdk";
import { message, submissionStatus } from "@foxytail/features";
import type {
  Download,
  DownloadQueue,
  Integration,
  Library,
  MediaRequest,
  components,
} from "@foxytail/contracts";
import { Choice } from "./Choice";
import { Button, useStyles } from "./controls";
import { DownloadRow } from "./DownloadRow";
import { ImportReview } from "./ImportReview";
import { NzbUpload, type NzbSelection } from "./NzbUpload";
import { usePullToRefresh } from "./usePullToRefresh";

type Row =
  | { type: "heading"; id: string; title: string }
  | { type: "submission"; id: string; value: components["schemas"]["SubmissionStatus"] }
  | { type: "download"; id: string; value: Download; history: boolean };

export function Downloads({
  api,
  run,
  selection,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  selection: NzbSelection;
}) {
  const styles = useStyles();
  const [services, setServices] = useState<Integration[]>([]);
  const [selected, setSelected] = useState("");
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [requests, setRequests] = useState<MediaRequest[]>([]);
  const [downloads, setDownloads] = useState<DownloadQueue>({
    queue: [],
    history: [],
    submissions: [],
  });
  const [loading, setLoading] = useState(true);
  const [queueLoaded, setQueueLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Download | null>(null);
  const generation = useRef(0);
  const changing = useRef(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void run(async () => {
      try {
        const integrations = await integrations_list(api);
        if (!active) return;
        const services = integrations.filter(
          (service) => isDownloader(service.kind) && service.enabled,
        );
        setServices(services);
        setSelected((id) =>
          services.some((service) => service.id === id) ? id : (services[0]?.id ?? ""),
        );
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
      generation.current++;
    };
  }, [api, run, attempt]);
  const refresh = useCallback(async () => {
    if (!selected) return;
    const current = generation.current;
    const [downloads, requests, libraries] = await Promise.all([
      integrations_queue(api, { id: selected }),
      requests_list(api),
      catalog_libraries(api),
    ]);
    if (current !== generation.current) return;
    setDownloads(downloads);
    setQueueLoaded(true);
    setRequests(requests);
    setLibraries(libraries.filter((library) => library.managed && library.available));
  }, [api, selected]);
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
      change(() => integrations_action(api, { id: selected }, { action, nzo_id: download.nzo_id }));
    };
    if (action === "cancel")
      Alert.alert("Cancel download?", undefined, [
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
        library.protected === request?.protected,
    );
  }
  const pullRefresh = usePullToRefresh(run, refresh);
  if (review)
    return (
      <ImportReview
        key={`${selected}:${review.nzo_id}`}
        api={api}
        integration={selected}
        nzo={review.nzo_id}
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
      id: value.nzo_id,
      value,
      history: false,
    })),
  );
  if (downloads.history.length) rows.push({ type: "heading", id: "history", title: "History" });
  rows.push(
    ...downloads.history.map((value): Row => ({
      type: "download",
      id: value.nzo_id,
      value,
      history: true,
    })),
  );
  return (
    <FlatList
      refreshControl={pullRefresh}
      data={rows}
      keyExtractor={(row) => `${row.type}:${row.id}`}
      ListHeaderComponent={
        <View style={styles.form}>
          <Text accessibilityRole="header" style={styles.heading}>
            Downloads
          </Text>
          {loading ? (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              Loading services...
            </Text>
          ) : (
            <>
              {selected && !queueLoaded && (
                <Text accessibilityLiveRegion="polite" style={styles.text}>
                  Loading downloads...
                </Text>
              )}
              {!services.length && <Text style={styles.text}>No download service configured.</Text>}
              <Choice
                label="Service"
                value={selected}
                disabled={busy}
                options={services.map((service) => ({ id: service.id, label: service.name }))}
                change={(id) => {
                  generation.current++;
                  setSelected(id);
                }}
              />
              <View style={styles.row}>
                <Button
                  title="Refresh downloads"
                  disabled={busy || !selected}
                  action={() => void run(refresh)}
                />
                <Button
                  title="Reload services"
                  disabled={busy}
                  action={() => setAttempt((value) => value + 1)}
                />
              </View>
              {selected && (
                <NzbUpload
                  key={selected}
                  api={api}
                  service={selected}
                  requests={requests}
                  libraries={libraries}
                  busy={busy}
                  run={run}
                  changed={refresh}
                  selection={selection}
                />
              )}
            </>
          )}
        </View>
      }
      ListEmptyComponent={
        !loading && selected && queueLoaded ? (
          <Text style={styles.text}>No downloads.</Text>
        ) : undefined
      }
      renderItem={({ item }) =>
        item.type === "heading" ? (
          <Text accessibilityRole="header" style={styles.heading}>
            {item.title}
          </Text>
        ) : item.type === "submission" ? (
          <View style={styles.item}>
            <Text accessibilityRole="header" style={styles.heading}>
              {item.value.title}
            </Text>
            <Text style={styles.text}>{submissionStatus(item.value)}</Text>
            {item.value.error_code && (
              <Text style={styles.text}>{message(new ApiError(item.value.error_code, 502))}</Text>
            )}
            {item.value.status === "pending_submission" && (
              <Button
                title="Cancel submission"
                disabled={busy}
                action={() =>
                  change(() => download_submission_cancel(api, { id: item.value.acquisition_id }))
                }
              />
            )}
            {requests.some(
              (request) =>
                request.id === item.value.request_id && request.status === "needs_attention",
            ) && (
              <Button
                title="Resume request"
                disabled={busy}
                action={() =>
                  change(() =>
                    requests_transition(
                      api,
                      { id: item.value.request_id },
                      { status: "monitoring" },
                    ),
                  )
                }
              />
            )}
          </View>
        ) : (
          <DownloadRow
            download={item.value}
            history={item.history}
            libraries={targets(item.value)}
            canImport={services.find((service) => service.id === selected)?.can_import ?? false}
            busy={busy}
            action={(actionName) => action(item.value, actionName)}
            review={() => setReview(item.value)}
            importFile={(library) =>
              change(() =>
                integrations_action(
                  api,
                  { id: selected },
                  { action: "import", nzo_id: item.value.nzo_id, library_id: library },
                ),
              )
            }
          />
        )
      }
    />
  );
}
