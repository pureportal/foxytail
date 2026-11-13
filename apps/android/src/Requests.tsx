import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, FlatList, Platform, StyleSheet, View } from "react-native";
import {
  ManualRequestDraft,
  ReleaseSubmission,
  isBookKind,
  isVideoKind,
  itemTitles,
  languageName,
  requestAssistantNote,
  requestStatus,
  requestQuotaMessage,
  type TitleTarget,
} from "@foxytail/features";
import {
  requests_detail,
  requests_quota,
  request_automatic_acquisition_disable,
  type Api,
} from "@foxytail/sdk";
import type { Identity, MediaRequest, Item, RequestQuotaUsage } from "@foxytail/contracts";
import { Button, IconButton, useStyles } from "./controls";
import { PageHeading } from "./PageHeading";
import { ProviderRequestForm } from "./ProviderRequestForm";
import { ReleaseReview } from "./ReleaseReview";
import { RequestMedia } from "./RequestMedia";
import { RequestEpisodes } from "./RequestEpisodes";

import { ManualRequestForm } from "./ManualRequestForm";
import { usePullToRefresh } from "./usePullToRefresh";
export function Requests({
  api,
  identity,
  run,
  play,
  openTitle,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => Promise<void>;
  openTitle: (target: TitleTarget) => void;
}) {
  const styles = useStyles();
  const requestStyles = useRequestsStyles();
  const [requests, setRequests] = useState<MediaRequest[]>([]);
  const [quota, setQuota] = useState<RequestQuotaUsage | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [disabling, setDisabling] = useState<string | null>(null);
  const [available, setAvailable] = useState<string | null>(null);
  const [episodes, setEpisodes] = useState<string | null>(null);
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
      api.request<MediaRequest[]>("/api/v1/requests"),
      requests_quota(api),
    ]);
    if (scope === generation.current) {
      setRequests(result);
      setQuota(quota);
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
      if (!request.submission_operation_id) continue;
      const model = submission(request.id);
      if (model.getSnapshot().running) continue;
      void run(async () => {
        if (await model.follow(request.submission_operation_id!)) await refresh();
      });
    }
  }, [requests, submission, run, refresh]);
  const watching = requests.some((request) => !["cancelled", "rejected"].includes(request.status));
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
  async function transition(id: string, status: string) {
    await api.request(`/api/v1/requests/${id}`, "PATCH", { status });
    await refresh();
  }
  async function openRequestTitle(id: string) {
    const scope = generation.current;
    const titles = itemTitles((await requests_detail(api, { id })).items);
    if (scope !== generation.current) return;
    if (titles.length === 1) openTitle(titles[0]!.target);
    else setAvailable(id);
  }
  const selected = requests.find((request) => request.id === review);
  const media = requests.find((request) => request.id === available);
  const episodeRequest = requests.find((request) => request.id === episodes);
  const pullRefresh = usePullToRefresh(run, refresh);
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
      refreshControl={pullRefresh}
      keyboardShouldPersistTaps="handled"
      removeClippedSubviews={!Platform.isTV}
      data={requests}
      keyExtractor={(request) => request.id}
      ListHeaderComponent={
        <View style={styles.form}>
          <PageHeading title="Requests">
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
          <ProviderRequestForm api={api} run={run} created={refresh} />
          <ManualRequestForm model={manualDraft} run={run} created={refresh} />
        </View>
      }
      renderItem={({ item }) => (
        <View style={styles.item}>
          <Text style={[styles.text, requestStyles.title]}>{item.title}</Text>
          {item.scope.type === "season" && (
            <Text style={[styles.text, requestStyles.detail]}>Season {item.scope.season}</Text>
          )}
          {item.scope.type === "episode" && (
            <Text style={[styles.text, requestStyles.detail]}>
              Season {item.scope.season}, episode {item.scope.episode}
            </Text>
          )}
          {item.scope.type === "absolute_episode" && (
            <Text style={[styles.text, requestStyles.detail]}>
              Absolute episode {item.scope.episode}
            </Text>
          )}
          {(item.languages ?? []).length > 0 && (
            <Text style={[styles.text, requestStyles.detail]}>
              {item.languages!.map((code) => languageName(code) || code).join(", ")}
            </Text>
          )}
          <Text style={[styles.text, requestStyles.status]}>{requestStatus(item)}</Text>
          {requestAssistantNote(item) && (
            <Text style={[styles.text, requestStyles.detail]}>{requestAssistantNote(item)}</Text>
          )}
          <View style={styles.row}>
            {item.scope.type === "season" && (
              <Button
                title="View episodes"
                label={`View episodes for ${item.title}`}
                action={() => setEpisodes(item.id)}
              />
            )}
            {identity.admin && item.automatic_acquisition && (
              <Button
                title="Disable automatic downloads"
                disabled={disabling !== null}
                action={() =>
                  void run(async () => {
                    setDisabling(item.id);
                    try {
                      await request_automatic_acquisition_disable(api, { id: item.id });
                      await refresh();
                    } finally {
                      setDisabling(null);
                    }
                  })
                }
              />
            )}
            {(item.status === "available" ||
              ["episodes_pending", "media_pending", "languages_pending"].includes(
                item.reason ?? "",
              )) &&
              (isVideoKind(item.kind) ? (
                <Button title="View media" action={() => setAvailable(item.id)} />
              ) : (
                <Button
                  title={isBookKind(item.kind) ? "Open book" : "Open album"}
                  action={() => void run(() => openRequestTitle(item.id))}
                />
              ))}
            {identity.admin && item.status === "monitoring" && (
              <Button
                title="Find releases"
                disabled={item.submission_pending && !item.submission_operation_id}
                action={() => setReview(item.id)}
              />
            )}
            {identity.admin && item.status === "needs_attention" && (
              <Button
                title="Resume request"
                action={() => void run(() => transition(item.id, "monitoring"))}
              />
            )}
            {identity.admin && item.status === "awaiting_approval" && (
              <>
                <Button
                  title="Approve"
                  action={() => void run(() => transition(item.id, "monitoring"))}
                />
                <Button
                  title="Reject"
                  action={() => void run(() => transition(item.id, "rejected"))}
                />
              </>
            )}
            {["awaiting_approval", "monitoring", "needs_attention"].includes(item.status) && (
              <Button
                title="Cancel request"
                action={() => void run(() => transition(item.id, "cancelled"))}
              />
            )}
          </View>
        </View>
      )}
    />
  );
}

function useRequestsStyles() {
  const { theme } = useTheme();
  return useMemo(
    () =>
      StyleSheet.create({
        title: { fontSize: 20, fontWeight: "600" },
        detail: { fontSize: 16, color: theme.colors.muted },
        status: { fontSize: 14, color: theme.colors.muted, textTransform: "capitalize" },
      }),
    [theme],
  );
}
