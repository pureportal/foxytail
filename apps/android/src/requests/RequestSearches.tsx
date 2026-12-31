import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { allPages, list_release_searches, type Api } from "@foxytail/sdk";
import {
  formatBytes,
  message,
  releaseReasons,
  requestAge,
  requestProgress,
  type RequestSearch,
} from "@foxytail/features";
import type { MediaRequest } from "@foxytail/contracts";
import { AssistantHistory } from "../AssistantHistory";
import { Disclosure } from "../Disclosure";
import { ErrorNotice } from "../Notices";
import { Text } from "../ThemedText";
import { Button, Loading, pageScroll, useStyles } from "../controls";
import { usePalette } from "../palette";
import { textStyles } from "../typography";
import { useBack } from "../useBack";

function reason(code: string) {
  return releaseReasons[code] ?? code.replaceAll("_", " ");
}

function outcome(search: RequestSearch) {
  if (search.chosen) return { label: "Downloaded", tone: "success" } as const;
  if (search.found === 0) return { label: "Nothing found", tone: "muted" } as const;
  if (search.usable > 0) return { label: `${search.usable} usable`, tone: "accent" } as const;
  return { label: "Nothing usable", tone: "warning" } as const;
}

function rejection(release: RequestSearch["releases"][number]) {
  return reason(
    release.reasons.find((code) => !code.endsWith("_matched")) ??
      release.reasons[0] ??
      "below_minimum_score",
  );
}

function Release({ release }: { release: RequestSearch["releases"][number] }) {
  const palette = usePalette();
  return (
    <View style={{ gap: 1, paddingTop: 4 }}>
      <Text
        numberOfLines={2}
        style={[textStyles.small, { color: release.usable ? palette.text : palette.muted }]}
      >
        {release.title}
      </Text>
      <Text
        style={[textStyles.small, { color: release.usable ? palette.success : palette.warning }]}
      >
        {release.usable ? `Score ${release.score}` : rejection(release)}
        {release.size ? `  ·  ${formatBytes(release.size)}` : ""}
      </Text>
    </View>
  );
}

function SearchEntry({ search, open }: { search: RequestSearch; open: boolean }) {
  const palette = usePalette();
  const result = outcome(search);
  const usable = search.releases.filter((release) => release.usable);
  const skipped = search.releases.filter((release) => !release.usable);
  const found = `${search.found} ${search.found === 1 ? "result" : "results"}`;
  return (
    <Disclosure
      label={`${search.indexer}, ${result.label}`}
      initiallyOpen={open}
      summary={
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[textStyles.label, { color: palette.text }]}>
            {search.indexer}
            <Text style={{ color: palette[result.tone] }}>{`  ${result.label}`}</Text>
          </Text>
          <Text style={[textStyles.small, { color: palette.muted }]}>
            {`${requestAge(search.createdAt)}  ·  ${found}`}
          </Text>
        </View>
      }
    >
      {search.chosen && (
        <Text style={[textStyles.small, { color: palette.success }]}>{search.chosen}</Text>
      )}
      {search.queries.length > 0 && (
        <Text style={[textStyles.small, { color: palette.muted }]}>
          {search.queries.join("  ·  ")}
        </Text>
      )}
      {search.reasons.length > 0 && (
        <View style={{ gap: 2 }}>
          {search.reasons.map((entry) => (
            <View key={entry.reason} style={{ flexDirection: "row", gap: 8 }}>
              <Text style={[textStyles.small, { flex: 1, color: palette.text }]}>
                {reason(entry.reason)}
              </Text>
              <Text style={[textStyles.small, { color: palette.muted }]}>{entry.count}</Text>
            </View>
          ))}
        </View>
      )}
      {usable.map((release, index) => (
        <Release key={`${release.title}:${index}`} release={release} />
      ))}
      {skipped.length > 0 && (
        <Disclosure
          label={`${skipped.length} skipped releases`}
          summary={
            <Text style={[textStyles.small, { flex: 1, color: palette.muted }]}>
              {skipped.length} skipped
            </Text>
          }
        >
          {skipped.map((release, index) => (
            <Release key={`${release.title}:${index}`} release={release} />
          ))}
        </Disclosure>
      )}
    </Disclosure>
  );
}

export function RequestSearches({
  api,
  request,
  close,
}: {
  api: Api;
  request: MediaRequest;
  close: () => void;
}) {
  const styles = useStyles();
  useBack(close);
  const [searches, setSearches] = useState<RequestSearch[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const load = () =>
      allPages((query) => list_release_searches(api, { id: request.id }, query)).then(
        (found) => {
          if (!active) return;
          setSearches(found);
          setError("");
        },
        (failure: unknown) => active && setError(message(failure)),
      );
    void load();
    const timer = setInterval(() => void load(), 20_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, request.id]);
  const palette = usePalette();
  const progress = requestProgress(request);
  return (
    <ScrollView
      {...pageScroll}
      contentContainerStyle={[pageScroll.contentContainerStyle, { gap: 10 }]}
    >
      <View style={styles.row}>
        <Button
          preferredFocus
          title="Requests"
          label="Back to requests"
          icon="back"
          action={close}
        />
      </View>
      <Text accessibilityRole="header" style={styles.heading}>
        Search history for {request.title}
      </Text>
      <Text style={[textStyles.small, { color: palette.muted }]}>
        <Text style={{ color: palette.text, fontWeight: "600" }}>{progress.label}</Text>
        {progress.detail ? `  ·  ${progress.detail}` : ""}
      </Text>
      {error !== "" && searches && <ErrorNotice message={error} dismiss={() => setError("")} />}
      {!searches && error === "" && <Loading />}
      {error !== "" && !searches && <Text style={styles.error}>{error}</Text>}
      {searches?.length === 0 && <Text style={styles.muted}>No searches yet.</Text>}
      {searches?.map((search, index) => (
        <SearchEntry key={search.id} search={search} open={index === 0} />
      ))}
      {(searches || error !== "") && <AssistantHistory api={api} request={request.id} title="AI" />}
    </ScrollView>
  );
}
