import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ManualRequestDraft,
  ReleaseSubmission,
  openRequestGroups,
  requestGroupCounts,
  requestGroupLabels,
  requestKindLabels,
  requestList,
  requestQuotaMessage,
  requestSettled,
  requestSortLabels,
  type RequestGroup,
  type RequestSort,
  type DiscoverTarget,
  type TitleTarget,
} from "@foxytail/features";
import { allPages, get_request_quota, list_requests, type Api } from "@foxytail/sdk";
import type { Identity, MediaRequest, Item, RequestQuotaUsage } from "@foxytail/contracts";
import { RequestComposer } from "./RequestComposer";
import { ActionDialog } from "./ActionDialog";
import { Icon } from "./Icon";
import { LoadFailed } from "./LoadFailed";
import { useFailedLoad } from "./LoadRetry";
import { FilterToggle, TitleFilters } from "./TitleFilters";
import { DownloadActivityBar } from "./RequestProgress";
import { RequestCard } from "./RequestCard";
import "./requests.css";

const groups = Object.keys(requestGroupLabels) as RequestGroup[];

function RequestListSkeleton() {
  const retry = useFailedLoad();
  if (retry) return <LoadFailed retry={retry} />;
  return (
    <div className="request-skeleton">
      <p role="status" className="sr-only">
        Loading requests
      </p>
      <ul className="request-list" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <li key={index}>
            <div className="request-card">
              <span className="request-skeleton-poster skeleton" />
              <div className="request-card-body">
                <span className="request-skeleton-line skeleton" />
                <span className="request-skeleton-line skeleton" />
                <span className="request-skeleton-bar skeleton" />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Requests({
  api,
  identity,
  run,
  play,
  openTitle,
  openDiscovered,
  discover,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => void;
  openTitle: (target: TitleTarget) => void;
  openDiscovered: (target: DiscoverTarget) => void;
  discover?: () => void;
}) {
  const [requests, setRequests] = useState<MediaRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [quota, setQuota] = useState<RequestQuotaUsage | null>(null);
  const [query, setQuery] = useState("");
  const [selectedGroups, setSelectedGroups] = useState<readonly RequestGroup[]>(openRequestGroups);
  const [kinds, setKinds] = useState<readonly string[]>([]);
  const [sort, setSort] = useState<RequestSort>("status");
  const generation = useRef(0);
  const manualDraft = useMemo(() => new ManualRequestDraft(api), [api]);
  const submissions = useMemo(() => new Map<string, ReleaseSubmission>(), [api]);
  const submission = useCallback(
    (request: string) => {
      let model = submissions.get(request);
      if (!model) {
        model = new ReleaseSubmission(api, request);
        submissions.set(request, model);
      }
      return model;
    },
    [api, submissions],
  );
  useEffect(
    () => () => {
      generation.current++;
      for (const model of submissions.values()) model.clear();
      manualDraft.clear();
    },
    [submissions, manualDraft],
  );
  const refresh = useCallback(async () => {
    const scope = generation.current;
    const [result, quota] = await Promise.all([
      allPages((query) => list_requests(api, query)),
      get_request_quota(api),
    ]);
    if (scope === generation.current) {
      setRequests(result);
      setQuota(quota);
      setLoaded(true);
    }
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    for (const request of requests) {
      if (!request.submissionOperationId) continue;
      const model = submission(request.id);
      if (model.getSnapshot().running) continue;
      void run(async () => {
        if (await model.follow(request.submissionOperationId!)) await refresh();
      });
    }
  }, [requests, submission, run, refresh]);
  const watching = requests.some((request) => !requestSettled(request));
  useEffect(() => {
    if (!watching) return;
    let pending = false;
    let active = true;
    const timer = setInterval(() => {
      if (pending || document.hidden) return;
      pending = true;
      void run(async () => {
        try {
          const requests = await allPages((query) => list_requests(api, query));
          if (active) setRequests(requests);
        } finally {
          pending = false;
        }
      });
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [watching, api, run]);
  const counts = requestGroupCounts(requests);
  const availableKinds = [...new Set(requests.map((request) => request.kind))].filter(
    (value) => value in requestKindLabels,
  );
  const visible = requestList(requests, { query, groups: selectedGroups, kinds }, sort);
  const toggleGroup = (group: RequestGroup) =>
    setSelectedGroups((current) =>
      current.includes(group) ? current.filter((entry) => entry !== group) : [...current, group],
    );
  const showEverything = () => {
    setQuery("");
    setKinds([]);
    setSelectedGroups(groups);
  };
  return (
    <section className="requests-page">
      <div className="requests-heading">
        <h1>Requests</h1>
        <div className="actions">
          <ActionDialog label="Request a title" icon="plus" primary steady>
            {(close) => (
              <RequestComposer
                api={api}
                model={manualDraft}
                run={run}
                created={async () => {
                  await refresh();
                  close();
                }}
              />
            )}
          </ActionDialog>
          <button
            className="icon-button"
            aria-label="Refresh requests"
            onClick={() => {
              manualDraft.dismissError();
              void run(refresh);
            }}
          >
            <Icon name="refresh" />
          </button>
        </div>
      </div>
      {requestQuotaMessage(quota) && <p role="status">{requestQuotaMessage(quota)}</p>}
      {requests.length > 0 && (
        <TitleFilters
          label="Requests"
          searchLabel="Search requests"
          query={query}
          onQuery={setQuery}
          onSearch={() => undefined}
          sort={{
            value: sort,
            options: requestSortLabels,
            onChange: (value) => setSort(value as RequestSort),
          }}
          active={kinds.length}
          onClear={() => setKinds([])}
          quick={groups
            .filter((group) => counts[group] > 0 || selectedGroups.includes(group))
            .map((group) => (
              <button
                key={group}
                type="button"
                className="title-filter-toggle request-group-toggle"
                data-group={group}
                aria-pressed={selectedGroups.includes(group)}
                onClick={() => toggleGroup(group)}
              >
                {requestGroupLabels[group]}
                <span className="request-group-count">{counts[group]}</span>
              </button>
            ))}
        >
          {availableKinds.map((kind) => (
            <FilterToggle
              key={kind}
              label={requestKindLabels[kind]!}
              pressed={kinds.includes(kind)}
              onChange={(pressed) =>
                setKinds((current) =>
                  pressed ? [...current, kind] : current.filter((entry) => entry !== kind),
                )
              }
            />
          ))}
        </TitleFilters>
      )}
      {loaded && !requests.length && (
        <div className="empty-state">
          <Icon name="requests" />
          <h2>No requests yet</h2>
          {discover && (
            <button className="primary requests-empty-action" onClick={discover}>
              Discover titles
            </button>
          )}
        </div>
      )}
      {requests.length > 0 && !visible.length && (
        <div className="empty-state">
          <h2>No matching requests</h2>
          <button onClick={showEverything}>Show all requests</button>
        </div>
      )}
      {!loaded && <RequestListSkeleton />}
      <ul className="request-list">
        {visible.map((request) => (
          <RequestCard
            key={request.id}
            api={api}
            identity={identity}
            request={request}
            submission={submission(request.id)}
            run={run}
            refresh={refresh}
            play={play}
            openTitle={openTitle}
            openDiscovered={openDiscovered}
          />
        ))}
      </ul>
      <DownloadActivityBar
        api={api}
        requests={requests}
        reveal={(request) => {
          showEverything();
          requestAnimationFrame(() =>
            document
              .querySelector(`[data-request-id="${request.id}"]`)
              ?.scrollIntoView({ behavior: "smooth", block: "center" }),
          );
        }}
      />
    </section>
  );
}
