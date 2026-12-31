import { Text } from "./ThemedText";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FlatList, View, Platform } from "react-native";
import {
  ReleaseSearch,
  ReleaseCatalog,
  AcquisitionSchedule,
  ReleaseSubmission,
  rankReleaseCandidates,
  rejectionSummary,
  releaseSearchFresh,
  orMissing,
  releaseSearchInput,
} from "@foxytail/features";
import {
  allPages,
  list_integrations,
  list_libraries,
  get_search_monitor,
  type Api,
} from "@foxytail/sdk";
import type { Integration, Library, MediaRequest, ReleaseCandidate } from "@foxytail/contracts";
import { Button, Field, useStyles } from "./controls";
import { Choice } from "./Choice";
import { ReleaseFilters } from "./ReleaseFilters";
import { ReleaseTarget } from "./ReleaseTarget";
import { useBack } from "./useBack";
import { ReleaseSchedule } from "./ReleaseSchedule";
import { RejectionFilter, ReleaseCandidateRow } from "./ReleaseCandidates";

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
  queue: (release: string) => Promise<void>;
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
  const filters = scheduleState.draft.search;
  const indexer = scheduleState.draft.indexer;
  const searching = useSyncExternalStore(search.subscribe, search.getSnapshot);
  const submitting = useSyncExternalStore(submission.subscribe, submission.getSnapshot);
  const [editingSchedule, setEditingSchedule] = useState(false);
  useBack(close, !editingSchedule);
  const generation = useRef(0);
  const [services, setServices] = useState<Integration[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [selected, setSelected] = useState<ReleaseCandidate | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const ranked = useMemo(() => rankReleaseCandidates(releases.items), [releases.items]);
  const summary = useMemo(() => rejectionSummary(ranked), [ranked]);
  const best = ranked.find((candidate) => candidate.assessment.eligible);
  const activeFilter = summary.some(([code]) => code === filter) ? filter : null;
  const visible = activeFilter
    ? ranked.filter((candidate) => candidate.assessment.reasons.includes(activeFilter))
    : ranked;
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
  useEffect(() => {
    const current = ++generation.current;
    setLoading(true);
    setSelected(null);
    void run(async () => {
      try {
        const [integrations, libraries, , monitor] = await Promise.all([
          allPages((query) => list_integrations(api, query)),
          allPages((query) => list_libraries(api, query)),
          catalog.refresh(),
          orMissing(get_search_monitor(api, { id: request.id })),
        ]);
        if (current !== generation.current) return;
        const services = integrations.filter((service) => service.enabled);
        const targets = libraries.filter(
          (library) =>
            library.available &&
            (!library.protected || request.protected) &&
            library.kinds.includes(request.kind),
        );
        setServices(services);
        setLibraries(targets);
        schedule.accept(monitor, services.find((service) => service.kind === "newznab")?.id ?? "");
        setLoaded(true);
        const latest = catalog.getSnapshot().search;
        if (!latest) return;
        if (releaseSearchFresh(latest)) {
          await catalog.refresh(latest.id);
          return;
        }
        const draft = schedule.getSnapshot().draft;
        if (!draft.indexer) return;
        const result = await search.search(releaseSearchInput(draft.indexer, draft.search));
        if (current === generation.current && result) await catalog.refresh(result.id);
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
      await catalog.refresh(result.id);
    }
  }
  const progress = submitting.running ? (
    <View style={[styles.actions, { gap: 12 }]}>
      <Text accessibilityLiveRegion="polite" style={styles.text}>
        Preparing download
      </Text>
      <Button
        destructive
        title="Cancel submission"
        disabled={submitting.cancelling}
        action={() => void run(cancel)}
      />
    </View>
  ) : null;
  if (editingSchedule)
    return (
      <ReleaseSchedule
        model={schedule}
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
        libraries={libraries}
        busy={busy}
        progress={progress}
        close={() => setSelected(null)}
        submit={() =>
          void run(async () => {
            await queue(selected.id);
            if (scope === generation.current) setSelected(null);
          })
        }
      />
    );
  const list = (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      style={{ flex: 1 }}
      data={visible}
      keyExtractor={(candidate) => candidate.id}
      ListHeaderComponent={
        <View style={styles.form}>
          <Button preferredFocus icon="back" title="Close release review" action={close} />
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
              <Field
                label="Search for"
                placeholder={request.title}
                maxLength={200}
                editable={!busy}
                value={filters.query}
                onChangeText={(query) => schedule.edit({ search: { ...filters, query } })}
              />
              <ReleaseFilters
                value={filters}
                change={(search) => schedule.edit({ search })}
                disabled={busy}
                kind={request.kind}
              />
              <View style={styles.actions}>
                <Button
                  title="Search releases"
                  busy={searching.running}
                  disabled={busy || !selectedIndexer}
                  action={() =>
                    void run(async () => {
                      await acceptSearch(
                        await search.search(releaseSearchInput(selectedIndexer, filters)),
                      );
                    })
                  }
                />
                {searching.running && (
                  <Button
                    destructive
                    title="Cancel search"
                    disabled={searching.cancelling}
                    action={() =>
                      void run(async () => {
                        await acceptSearch(await search.cancel());
                      })
                    }
                  />
                )}
              </View>
              <View style={styles.actions}>
                <Button
                  title="Search schedule"
                  disabled={busy || (!selectedIndexer && !scheduleState.monitor)}
                  action={() => setEditingSchedule(true)}
                />
                {releases.search?.nextOffset != null && (
                  <Button
                    title="Find more releases"
                    disabled={busy}
                    action={() => {
                      const source = releases.search!;
                      void run(async () => {
                        await acceptSearch(await search.more(source.id, source.nextOffset!));
                      });
                    }}
                  />
                )}
              </View>
              <RejectionFilter
                eligible={ranked.filter((candidate) => candidate.assessment.eligible).length}
                summary={summary}
                value={activeFilter}
                change={setFilter}
              />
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
        <ReleaseCandidateRow
          candidate={item}
          best={item === best}
          busy={busy}
          select={() => setSelected(item)}
        />
      )}
    />
  );
  return (
    <View style={{ flex: 1 }}>
      {list}
      {progress}
    </View>
  );
}
