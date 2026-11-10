import { isDownloader } from "@foxytail/features";
import { Text } from "./ThemedText";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FlatList, View } from "react-native";
import {
  ReleaseSearch,
  ReleaseCatalog,
  AcquisitionSchedule,
  ReleaseSubmission,
  releasePolicy,
  releaseReasons,
} from "@foxytail/features";
import {
  integrations_list,
  catalog_libraries,
  request_search_monitor,
  type Api,
} from "@foxytail/sdk";
import type { Integration, Library, MediaRequest, ReleaseCandidate } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";
import { Choice } from "./Choice";
import { ReleaseFilters } from "./ReleaseFilters";
import { ReleaseTarget } from "./ReleaseTarget";
import { useBack } from "./useBack";
import { ReleaseSchedule } from "./ReleaseSchedule";

export function ReleaseReview({
  api,
  request,
  submission,
  queue,
  cancel,
  close,
  run,
  updated,
}: {
  api: Api;
  request: MediaRequest;
  submission: ReleaseSubmission;
  queue: (release: string, target: Parameters<ReleaseSubmission["submit"]>[1]) => Promise<void>;
  cancel: () => Promise<void>;
  close: () => void;
  run: (work: () => Promise<void>) => Promise<void>;
  updated: () => Promise<void>;
}) {
  const styles = useStyles();
  const search = useMemo(() => new ReleaseSearch(api, request.id), [api, request.id]);
  const catalog = useMemo(() => new ReleaseCatalog(api, request.id), [api, request.id]);
  const releases = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot);
  const schedule = useMemo(() => new AcquisitionSchedule(api, request.id), [api, request.id]);
  const scheduleState = useSyncExternalStore(schedule.subscribe, schedule.getSnapshot);
  const policy = scheduleState.draft.policy;
  const indexer = scheduleState.draft.indexer;
  const searching = useSyncExternalStore(search.subscribe, search.getSnapshot);
  const submitting = useSyncExternalStore(submission.subscribe, submission.getSnapshot);
  const [editingSchedule, setEditingSchedule] = useState(false);
  useBack(close, !editingSchedule);
  const generation = useRef(0);
  const [services, setServices] = useState<Integration[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [selected, setSelected] = useState<ReleaseCandidate | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const busy =
    loading ||
    releases.loading ||
    searching.running ||
    submitting.running ||
    scheduleState.loading ||
    scheduleState.saving;
  const indexers = services.filter((service) => service.kind === "newznab");
  const selectedIndexer = indexers.some((service) => service.id === indexer) ? indexer : "";
  const downloaders = services.filter(
    (service) => isDownloader(service.kind) && service.can_import,
  );
  useEffect(() => {
    const current = ++generation.current;
    setLoading(true);
    setSelected(null);
    setExpanded(null);
    void run(async () => {
      try {
        const [integrations, libraries, , monitor] = await Promise.all([
          integrations_list(api),
          catalog_libraries(api),
          catalog.refresh(),
          request_search_monitor(api, { id: request.id }),
        ]);
        if (current !== generation.current) return;
        const services = integrations.filter((service) => service.enabled);
        const targets = libraries.filter(
          (library) =>
            library.managed &&
            library.available &&
            library.protected === request.protected &&
            library.kinds.includes(request.kind),
        );
        setServices(services);
        setLibraries(targets);
        schedule.accept(monitor, services.find((service) => service.kind === "newznab")?.id ?? "");
        setLoaded(true);
      } finally {
        if (current === generation.current) setLoading(false);
      }
    });
    return () => {
      generation.current++;
      search.clear();
      catalog.clear();
      schedule.clear();
    };
  }, [api, request.id, request.kind, run, search, catalog, schedule, attempt]);
  const scope = generation.current;
  async function acceptSearch(result: Awaited<ReturnType<ReleaseSearch["search"]>>) {
    if (scope === generation.current && result) {
      setSelected(null);
      setExpanded(null);
      await catalog.refresh(result.id);
    }
  }
  const progress = submitting.running ? (
    <>
      <Text accessibilityLiveRegion="polite" style={styles.text}>
        Preparing download
      </Text>
      <Button
        title="Cancel submission"
        disabled={submitting.cancelling}
        action={() => void run(cancel)}
      />
    </>
  ) : null;
  if (editingSchedule)
    return (
      <ReleaseSchedule
        model={schedule}
        downloaders={downloaders}
        libraries={libraries}
        updated={updated}
        run={run}
        close={() => setEditingSchedule(false)}
      />
    );
  if (selected)
    return (
      <ReleaseTarget
        key={selected.id}
        release={selected}
        downloaders={downloaders}
        libraries={libraries}
        busy={busy}
        progress={progress}
        close={() => setSelected(null)}
        submit={(target) =>
          void run(async () => {
            await queue(selected.id, target);
            if (scope === generation.current) setSelected(null);
          })
        }
      />
    );
  return (
    <FlatList
      data={releases.items}
      keyExtractor={(candidate) => candidate.id}
      ListHeaderComponent={
        <View style={styles.form}>
          <Button title="Close release review" action={close} />
          <Text accessibilityRole="header" style={styles.heading}>
            {request.title}
          </Text>
          {loading ? (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              Loading releases...
            </Text>
          ) : !loaded ? (
            <Button title="Reload releases" action={() => setAttempt((value) => value + 1)} />
          ) : (
            <>
              {!indexers.length && <Text style={styles.text}>No indexer configured.</Text>}
              <Choice
                label="Indexer"
                value={selectedIndexer}
                options={indexers.map((service) => ({ id: service.id, label: service.name }))}
                disabled={busy}
                change={(id) => {
                  schedule.edit({ indexer: id });
                  setSelected(null);
                }}
              />
              <ReleaseFilters
                kind={request.kind}
                value={policy}
                change={(policy) => schedule.edit({ policy })}
                disabled={busy}
              />
              <Button
                title={searching.running ? "Searching..." : "Search releases"}
                disabled={busy || !selectedIndexer}
                action={() =>
                  void run(async () => {
                    await acceptSearch(
                      await search.search({
                        indexer_id: selectedIndexer,
                        policy: releasePolicy(policy),
                      }),
                    );
                  })
                }
              />
              {searching.running && (
                <Button
                  title="Cancel search"
                  disabled={searching.cancelling}
                  action={() =>
                    void run(async () => {
                      await acceptSearch(await search.cancel());
                    })
                  }
                />
              )}
              {releases.search?.next_offset != null && (
                <Button
                  title="Find more releases"
                  disabled={busy}
                  action={() => {
                    const source = releases.search!;
                    void run(async () => {
                      await acceptSearch(await search.more(source.id, source.next_offset!));
                    });
                  }}
                />
              )}
              <Button
                title="Search schedule"
                disabled={busy || (!selectedIndexer && !scheduleState.monitor)}
                action={() => setEditingSchedule(true)}
              />
              {progress}
              {(releases.canPrevious || releases.nextCursor) && (
                <View style={styles.form}>
                  <Button
                    title="Previous releases"
                    disabled={busy || !releases.canPrevious}
                    action={() => void run(() => catalog.previous())}
                  />
                  <Button
                    title="Next releases"
                    disabled={busy || !releases.nextCursor}
                    action={() => void run(() => catalog.next())}
                  />
                </View>
              )}
            </>
          )}
        </View>
      }
      ListEmptyComponent={
        loaded && !searching.running ? <Text style={styles.text}>No releases.</Text> : undefined
      }
      renderItem={({ item }) => (
        <View style={styles.item}>
          <Text style={styles.text}>{item.release.title}</Text>
          <Text style={styles.text}>{(item.release.size / (1024 * 1024)).toFixed(1)} MiB</Text>
          <Button
            title={expanded === item.id ? "Hide selection reasons" : "Selection reasons"}
            action={() => setExpanded(expanded === item.id ? null : item.id)}
          />
          {expanded === item.id &&
            item.assessment.reasons.map((code) => (
              <Text key={code} style={styles.text}>
                {releaseReasons[code] ?? code.replaceAll("_", " ")}
              </Text>
            ))}
          <Button
            title="Select release"
            disabled={busy || !item.assessment.eligible}
            action={() => setSelected(item)}
          />
        </View>
      )}
    />
  );
}
