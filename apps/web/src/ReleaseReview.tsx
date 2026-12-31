import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ReleaseCandidates } from "./ReleaseCandidates";
import {
  AcquisitionSchedule,
  ReleaseSearch,
  ReleaseCatalog,
  ReleaseSubmission,
  holdsKind,
  releaseProblems,
  releaseReasonText,
  releaseSearchFresh,
  orMissing,
  releaseSearchInput,
} from "@foxytail/features";
import { ReleaseFilters } from "./ReleaseFilters";
import { ReleaseSchedule } from "./ReleaseSchedule";
import { StableLabel } from "./StableLabel";
import {
  allPages,
  get_search_monitor,
  list_integrations,
  list_libraries,
  type Api,
} from "@foxytail/sdk";
import type { Integration, Library, MediaRequest, ReleaseCandidate } from "@foxytail/contracts";

export function ReleaseReview({
  api,
  request,
  submission,
  queue,
  cancel,
  run,
  updated,
}: {
  api: Api;
  request: MediaRequest;
  submission: ReleaseSubmission;
  queue: (release: string) => Promise<void>;
  cancel: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  updated: () => Promise<void>;
}) {
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<ReleaseCandidate | null>(null);
  const generation = useRef(0);
  const target = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (selected) target.current?.focus();
  }, [selected]);
  const search = useMemo(() => new ReleaseSearch(api, request.id), [api, request.id]);
  const catalog = useMemo(() => new ReleaseCatalog(api, request.id), [api, request.id]);
  const releases = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot);
  const schedule = useMemo(() => new AcquisitionSchedule(api, request.id), [api, request.id]);
  const scheduleState = useSyncExternalStore(schedule.subscribe, schedule.getSnapshot);
  const searchState = useSyncExternalStore(search.subscribe, search.getSnapshot);
  const submissionState = useSyncExternalStore(submission.subscribe, submission.getSnapshot);
  const working =
    busy ||
    releases.loading ||
    searchState.running ||
    submissionState.running ||
    scheduleState.loading ||
    scheduleState.saving;
  async function acceptSearch(result: Awaited<ReturnType<ReleaseSearch["search"]>>) {
    if (!result) return;
    await catalog.refresh(result.id);
  }
  useEffect(() => {
    const operation = ++generation.current;
    setBusy(true);
    setSelected(null);
    void run(async () => {
      try {
        const [integrations, libraries, , monitor] = await Promise.all([
          allPages((query) => list_integrations(api, query)),
          allPages((query) => list_libraries(api, query)),
          catalog.refresh(),
          orMissing(get_search_monitor(api, { id: request.id })),
        ]);
        if (generation.current !== operation) return;
        setIntegrations(integrations.filter((integration) => integration.enabled));
        setLibraries(
          libraries.filter(
            (library) =>
              (!library.protected || request.protected) &&
              holdsKind(library, request.kind) &&
              library.available,
          ),
        );
        schedule.accept(
          monitor,
          integrations.find((item) => item.enabled && item.kind === "newznab")?.id ?? "",
        );
        const latest = catalog.getSnapshot().search;
        if (!latest) return;
        if (releaseSearchFresh(latest)) {
          await catalog.refresh(latest.id);
          return;
        }
        const draft = schedule.getSnapshot().draft;
        if (!draft.indexer) return;
        const result = await search.search(releaseSearchInput(draft.indexer, draft.search));
        if (generation.current === operation) await acceptSearch(result);
      } finally {
        if (generation.current === operation) setBusy(false);
      }
    });
    return () => {
      generation.current += 1;
      search.clear();
      catalog.clear();
      schedule.clear();
    };
  }, [api, request.id, request.kind, run, search, catalog, schedule, attempt]);
  const indexers = integrations.filter((integration) => integration.kind === "newznab");
  const downloadLabel = selected?.assessment.eligible ? "Download release" : "Download anyway";
  return (
    <section className="release-review" aria-label={`Releases for ${request.title}`}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const operation = generation.current;
          setBusy(true);
          setSelected(null);
          void run(async () => {
            try {
              const result = await search.search(
                releaseSearchInput(scheduleState.draft.indexer, scheduleState.draft.search),
              );
              if (generation.current !== operation) return;
              await acceptSearch(result);
            } finally {
              if (generation.current === operation) setBusy(false);
            }
          });
        }}
      >
        <label>
          Indexer
          <select
            name="indexer"
            required
            disabled={working || !scheduleState.loaded}
            value={scheduleState.draft.indexer}
            onChange={(event) => schedule.edit({ indexer: event.target.value })}
          >
            <option value="" disabled>
              Select indexer
            </option>
            {indexers.map((integration) => (
              <option key={integration.id} value={integration.id}>
                {integration.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Search for
          <input
            type="search"
            maxLength={200}
            placeholder={request.title}
            disabled={working || !scheduleState.loaded}
            value={scheduleState.draft.search.query}
            onChange={(event) =>
              schedule.edit({
                search: { ...scheduleState.draft.search, query: event.target.value },
              })
            }
          />
        </label>
        <ReleaseFilters
          kind={request.kind}
          value={scheduleState.draft.search}
          change={(search) => schedule.edit({ search })}
          disabled={working || !scheduleState.loaded}
        />
        <div className="release-operation">
          {!busy && !scheduleState.loaded ? (
            <button
              type="button"
              className="primary"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Reload releases
            </button>
          ) : (
            <button
              className="primary"
              disabled={working || !scheduleState.loaded || !scheduleState.draft.indexer}
            >
              <StableLabel
                value={searchState.running ? "Searching…" : "Search releases"}
                options={["Search releases", "Searching…"]}
              />
            </button>
          )}
          <span className="stable-slot">
            <button
              type="button"
              data-shown={searchState.running || undefined}
              disabled={!searchState.running || searchState.cancelling}
              onClick={() => void run(async () => acceptSearch(await search.cancel()))}
            >
              <StableLabel
                value={searchState.cancelling ? "Cancelling…" : "Cancel search"}
                options={["Cancel search", "Cancelling…"]}
              />
            </button>
            <button
              type="button"
              data-shown={submissionState.running || undefined}
              disabled={!submissionState.running || submissionState.cancelling}
              onClick={() => void run(cancel)}
            >
              <StableLabel
                value={submissionState.cancelling ? "Cancelling…" : "Cancel submission"}
                options={["Cancel submission", "Cancelling…"]}
              />
            </button>
          </span>
        </div>
        <ReleaseSchedule
          model={schedule}
          libraries={libraries}
          disabled={working}
          run={run}
          updated={updated}
        />
        {scheduleState.loaded && !indexers.length && <p>Add a Newznab integration in Settings.</p>}
      </form>
      {releases.search?.nextOffset != null && (
        <button
          type="button"
          disabled={working}
          onClick={() => {
            const source = releases.search!;
            const operation = generation.current;
            void run(async () => {
              const result = await search.more(source.id, source.nextOffset!);
              if (generation.current === operation) await acceptSearch(result);
            });
          }}
        >
          Find more releases
        </button>
      )}
      {(releases.canPrevious || releases.nextCursor) && (
        <nav aria-label="Release pages">
          <button
            type="button"
            disabled={working || !releases.canPrevious}
            onClick={() => void run(() => catalog.previous())}
          >
            Previous releases
          </button>
          <button
            type="button"
            disabled={working || !releases.nextCursor}
            onClick={() => void run(() => catalog.next())}
          >
            Next releases
          </button>
        </nav>
      )}
      <ReleaseCandidates candidates={releases.items} busy={working} select={setSelected} />
      {selected && (
        <form
          ref={target}
          tabIndex={-1}
          aria-label={selected.release.title}
          onSubmit={(event) => {
            event.preventDefault();
            const operation = generation.current;
            setBusy(true);
            void run(async () => {
              try {
                await queue(selected.id);
              } finally {
                if (generation.current === operation) setBusy(false);
              }
            });
          }}
        >
          <h4>{selected.release.title}</h4>
          {!selected.assessment.eligible && (
            <p className="release-candidate-rejected">
              {releaseProblems(selected).map(releaseReasonText).join(" · ")}
            </p>
          )}
          <button disabled={working || !libraries.length}>
            <StableLabel
              value={submissionState.running ? "Preparing download…" : downloadLabel}
              options={[downloadLabel, "Preparing download…"]}
            />
          </button>
          {!libraries.length && <p>Add a library in Settings.</p>}
        </form>
      )}
    </section>
  );
}
