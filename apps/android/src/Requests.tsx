import { Text } from "./ThemedText";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, FlatList, Platform, View } from "react-native";
import {
  ManualRequestDraft,
  ReleaseSubmission,
  isBookKind,
  isVideoKind,
  itemTitles,
  openRequestGroups,
  requestGroupCounts,
  requestGroupLabels,
  requestKindLabels,
  requestActions,
  requestList,
  requestQuotaMessage,
  requestSettled,
  requestSortLabels,
  type RequestGroup,
  type RequestSort,
  type TitleTarget,
  offersReleaseChoice,
} from "@foxytail/features";
import {
  allPages,
  approve_request,
  cancel_request,
  control_download,
  get_request,
  get_request_quota,
  list_requests,
  reject_request,
  retry_request,
  type Api,
} from "@foxytail/sdk";
import type { Identity, MediaRequest, Item, RequestQuotaUsage } from "@foxytail/contracts";
import {
  Button,
  Chip,
  ChipRow,
  pageScroll,
  IconButton,
  SearchField,
  useStyles,
  Loading,
} from "./controls";
import { PageHeading } from "./PageHeading";
import { ReleaseReview } from "./ReleaseReview";
import { RequestMedia } from "./RequestMedia";
import { RequestEpisodes } from "./RequestEpisodes";
import { RequestComposer } from "./RequestComposer";
import { usePullToRefresh } from "./usePullToRefresh";
import { RequestCard } from "./requests/RequestCard";
import { DownloadActivity } from "./requests/DownloadActivity";
import { RequestSearches } from "./requests/RequestSearches";
import { RequestImport } from "./requests/RequestImport";
import { showDialog } from "./ConfirmDialog";
import { useListMemory } from "./useListMemory";

type RequestView = "episodes" | "media" | "searches" | "releases" | "files";

const allGroups = Object.keys(requestGroupLabels) as RequestGroup[];

function toggled<Value>(values: readonly Value[], value: Value) {
  return values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];
}

export function Requests({
  api,
  identity,
  run,
  play,
  openTitle,
  discover,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => Promise<void>;
  openTitle: (target: TitleTarget) => void;
  discover?: () => void;
}) {
  const styles = useStyles();
  const [requests, setRequests] = useState<MediaRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [searches, setSearches] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<readonly RequestGroup[]>(openRequestGroups);
  const [kinds, setKinds] = useState<readonly string[]>([]);
  const [sort, setSort] = useState<RequestSort>("status");
  const memory = useListMemory<MediaRequest>("requests");
  const list = memory.listProps.ref;
  const [quota, setQuota] = useState<RequestQuotaUsage | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [files, setFiles] = useState<string | null>(null);
  const [available, setAvailable] = useState<string | null>(null);
  const [episodes, setEpisodes] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const generation = useRef(0);
  const manualDraft = useMemo(() => new ManualRequestDraft(api), [api]);
  const submissions = useMemo(() => new Map<string, ReleaseSubmission>(), [api]);
  const submission = useCallback(
    (id: string) => {
      let model = submissions.get(id);
      if (!model) {
        model = new ReleaseSubmission(api, id);
        submissions.set(id, model);
      }
      return model;
    },
    [api, submissions],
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
  useEffect(
    () => () => {
      generation.current++;
      for (const model of submissions.values()) model.clear();
      manualDraft.clear();
    },
    [submissions, manualDraft],
  );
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
    let polling = false;
    const timer = setInterval(() => {
      if (polling || AppState.currentState !== "active") return;
      polling = true;
      void run(async () => {
        try {
          await refresh();
        } finally {
          polling = false;
        }
      });
    }, 3000);
    return () => clearInterval(timer);
  }, [watching, refresh, run]);
  async function transition(
    id: string,
    change: (api: Api, parameters: { id: string }) => Promise<unknown>,
  ) {
    await change(api, { id });
    await refresh();
  }
  async function openRequestTitle(id: string) {
    const scope = generation.current;
    const titles = itemTitles((await get_request(api, { id })).items);
    if (scope !== generation.current) return;
    if (titles.length === 1) openTitle(titles[0]!.target);
    else setAvailable(id);
  }
  async function checkAgain(request: MediaRequest) {
    await control_download(api, {
      action: "reinspect",
      downloadId: request.download!.downloadId!,
    });
    await refresh();
  }
  function searchAgain(request: MediaRequest) {
    if (!requestActions(request).discardsDownload) {
      void run(() => transition(request.id, retry_request));
      return;
    }
    showDialog("Delete the downloaded files and look for another release?", undefined, [
      { text: "Keep", style: "cancel" },
      {
        text: "Search again",
        style: "destructive",
        onPress: () => void run(() => transition(request.id, retry_request)),
      },
    ]);
  }
  function cancel(request: MediaRequest) {
    showDialog(`Stop downloading ${request.title}?`, undefined, [
      { text: "Keep", style: "cancel" },
      {
        text: "Cancel request",
        style: "destructive",
        onPress: () => void run(() => transition(request.id, cancel_request)),
      },
    ]);
  }
  const availableKinds = [...new Set(requests.map((request) => request.kind))].filter(
    (value) => value in requestKindLabels,
  );
  const counts = requestGroupCounts(requests);
  const visible = requestList(requests, { query, groups, kinds }, sort);
  const clearFilters = () => {
    setQuery("");
    setGroups(allGroups);
    setKinds([]);
  };
  const reveal = (request: MediaRequest) => {
    clearFilters();
    const everything = requestList(requests, { query: "", groups: allGroups, kinds: [] }, sort);
    const index = everything.findIndex((entry) => entry.id === request.id);
    if (index < 0) return;
    requestAnimationFrame(() =>
      list.current?.scrollToIndex({ index, viewPosition: 0.2, animated: true }),
    );
  };
  const selected = requests.find((request) => request.id === review);
  const searchRequest = requests.find((request) => request.id === searches);
  const media = requests.find((request) => request.id === available);
  const episodeRequest = requests.find((request) => request.id === episodes);
  const filesRequest = requests.find((request) => request.id === files);
  const pullRefresh = usePullToRefresh(run, refresh);
  if (filesRequest?.download?.downloadId)
    return (
      <RequestImport
        key={filesRequest.id}
        api={api}
        request={filesRequest}
        download={filesRequest.download.downloadId}
        run={run}
        close={() => setFiles(null)}
        changed={async () => {
          setFiles(null);
          await refresh();
        }}
      />
    );
  if (searchRequest)
    return (
      <RequestSearches
        key={searchRequest.id}
        api={api}
        request={searchRequest}
        close={() => setSearches(null)}
      />
    );
  if (episodeRequest)
    return (
      <RequestEpisodes
        key={episodeRequest.id}
        api={api}
        request={episodeRequest}
        run={run}
        close={() => setEpisodes(null)}
      />
    );
  if (media)
    return (
      <RequestMedia
        key={media.id}
        api={api}
        request={media}
        play={play}
        openTitle={openTitle}
        run={run}
        close={() => setAvailable(null)}
      />
    );
  if (selected && selected.status === "monitoring" && identity.admin) {
    const model = submission(selected.id);
    return (
      <ReleaseReview
        key={selected.id}
        api={api}
        request={selected}
        submission={model}
        run={run}
        updated={refresh}
        close={() => setReview(null)}
        queue={async (release) => {
          const scope = generation.current;
          const acquired = await model.submit(release);
          if (scope !== generation.current) return;
          if (acquired) setReview(null);
          await refresh();
        }}
        cancel={async () => {
          const scope = generation.current;
          await model.cancel();
          if (scope === generation.current) await refresh();
        }}
      />
    );
  }
  return (
    <FlatList
      {...memory.listProps}
      refreshControl={pullRefresh}
      keyboardShouldPersistTaps="handled"
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      data={visible}
      keyExtractor={(request) => request.id}
      onScrollToIndexFailed={({ index, averageItemLength }) => {
        list.current?.scrollToOffset({ offset: averageItemLength * index, animated: true });
        setTimeout(
          () => list.current?.scrollToIndex({ index, viewPosition: 0.2, animated: true }),
          250,
        );
      }}
      ListHeaderComponent={
        <View style={styles.form}>
          <PageHeading title="Requests">
            <Button primary icon="plus" title="Request a title" action={() => setComposing(true)} />
            <IconButton
              icon="refresh"
              label="Refresh requests"
              action={() => {
                manualDraft.dismissError();
                void run(refresh);
              }}
            />
          </PageHeading>
          {requestQuotaMessage(quota) && (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              {requestQuotaMessage(quota)}
            </Text>
          )}
          {composing && (
            <RequestComposer
              api={api}
              model={manualDraft}
              run={run}
              created={async () => {
                setComposing(false);
                await refresh();
              }}
              close={() => setComposing(false)}
            />
          )}
          <DownloadActivity api={api} requests={requests} reveal={reveal} />
          {requests.length > 0 && (
            <View style={{ gap: 4 }}>
              <SearchField
                accessibilityLabel="Search requests"
                placeholder="Search requests"
                value={query}
                onChangeText={setQuery}
              />
              <ChipRow>
                {allGroups
                  .filter((group) => counts[group] > 0 || groups.includes(group))
                  .map((group) => (
                    <Chip
                      key={group}
                      title={`${requestGroupLabels[group]}  ${counts[group]}`}
                      label={`${requestGroupLabels[group]}, ${counts[group]}`}
                      selected={groups.includes(group)}
                      action={() => setGroups((current) => toggled(current, group))}
                    />
                  ))}
              </ChipRow>
              {availableKinds.length > 1 && (
                <ChipRow>
                  {availableKinds.map((value) => (
                    <Chip
                      key={value}
                      title={requestKindLabels[value]!}
                      selected={kinds.includes(value)}
                      action={() => setKinds((current) => toggled(current, value))}
                    />
                  ))}
                </ChipRow>
              )}
              <ChipRow>
                {(Object.entries(requestSortLabels) as [RequestSort, string][]).map(
                  ([value, label]) => (
                    <Chip
                      key={value}
                      title={label}
                      label={`Sort by ${label}`}
                      selected={sort === value}
                      action={() => setSort(value)}
                    />
                  ),
                )}
              </ChipRow>
            </View>
          )}
        </View>
      }
      ListEmptyComponent={
        !loaded ? (
          <Loading label="Loading requests" />
        ) : (
          <View style={{ alignItems: "center", gap: 8, paddingVertical: 32 }}>
            <Text style={styles.section}>
              {requests.length ? "No matching requests" : "No requests yet"}
            </Text>
            {requests.length > 0 && <Button title="Clear filters" action={clearFilters} />}
            {!requests.length && discover && (
              <Button title="Discover titles" primary action={discover} />
            )}
          </View>
        )
      }
      renderItem={({ item }) => {
        const opened = (view: RequestView) => () => {
          memory.remember(`${item.id}:${view}`);
          if (view === "episodes") setEpisodes(item.id);
          if (view === "media") setAvailable(item.id);
          if (view === "searches") setSearches(item.id);
          if (view === "releases") setReview(item.id);
          if (view === "files") setFiles(item.id);
        };
        const returning = (view: RequestView) => memory.focusProps(`${item.id}:${view}`);
        const actions = requestActions(item);
        return (
          <RequestCard api={api} request={item}>
            {identity.admin && item.status === "awaiting_approval" && (
              <Button
                title="Approve"
                primary
                action={() => void run(() => transition(item.id, approve_request))}
              />
            )}
            {identity.admin && offersReleaseChoice(item) && (
              <Button
                title="Choose release"
                primary
                action={opened("releases")}
                {...returning("releases")}
              />
            )}
            {identity.admin && actions.reviewFiles && (
              <Button
                title="Review files"
                primary
                action={opened("files")}
                {...returning("files")}
              />
            )}
            {identity.admin && actions.checkAgain && (
              <Button
                title="Check again"
                primary={!actions.reviewFiles}
                action={() => void run(() => checkAgain(item))}
              />
            )}
            {identity.admin && actions.retryImport && (
              <Button
                title="Retry import"
                primary
                action={() => void run(() => transition(item.id, retry_request))}
              />
            )}
            {identity.admin && actions.searchAgain && (
              <Button
                title="Search again"
                primary={!actions.checkAgain && item.status !== "monitoring"}
                action={() => searchAgain(item)}
              />
            )}
            {(item.status === "available" ||
              ["episodes_pending", "media_pending", "languages_pending"].includes(
                item.reason ?? "",
              )) &&
              (isVideoKind(item.kind) ? (
                <Button
                  title="View media"
                  icon="movies"
                  action={opened("media")}
                  {...returning("media")}
                />
              ) : (
                <Button
                  title={isBookKind(item.kind) ? "Open book" : "Open album"}
                  icon={isBookKind(item.kind) ? "book" : "music"}
                  action={() =>
                    void run(async () => {
                      memory.remember(`${item.id}:media`);
                      await openRequestTitle(item.id);
                    })
                  }
                  {...returning("media")}
                />
              ))}
            {(item.scope.type === "season" || item.episodeSummary) && (
              <Button
                title="View episodes"
                label={`View episodes for ${item.title}`}
                action={opened("episodes")}
                {...returning("episodes")}
              />
            )}
            {identity.admin && item.activity?.lastSearchAt && (
              <Button
                title="Search history"
                action={opened("searches")}
                {...returning("searches")}
              />
            )}
            {identity.admin && item.status === "awaiting_approval" && (
              <Button
                title="Reject"
                destructive
                action={() =>
                  void run(() =>
                    transition(item.id, (api, parameters) => reject_request(api, parameters, {})),
                  )
                }
              />
            )}
            {["awaiting_approval", "monitoring", "needs_attention"].includes(item.status) && (
              <Button title="Cancel request" destructive action={() => cancel(item)} />
            )}
          </RequestCard>
        );
      }}
    />
  );
}
