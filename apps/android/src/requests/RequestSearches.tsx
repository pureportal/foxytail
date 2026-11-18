import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { request_searches, type Api } from "@foxytail/sdk";
import { formatBytes, message, releaseReasons, type RequestSearch } from "@foxytail/features";
import type { MediaRequest } from "@foxytail/contracts";
import { AssistantHistory } from "../AssistantHistory";
import { Disclosure } from "../Disclosure";
import { FloatingError } from "../FloatingError";
import { Text } from "../ThemedText";
import { Button, pageScroll, useStyles } from "../controls";
import { usePalette } from "../palette";
import { textStyles } from "../typography";
import { useBack } from "../useBack";

function reason(code: string) {
  return releaseReasons[code] ?? code.replaceAll("_", " ");
}

function SearchEntry({ search, open }: { search: RequestSearch; open: boolean }) {
  const palette = usePalette();
  const time = new Date(search.created_at).toLocaleString(undefined, {
    dateStyle: "short",
    timeStyle: "short",
  });
  const count =
    search.found === 0 ? "Nothing found" : `${search.found} found, ${search.usable} usable`;
  return (
    <Disclosure
      label={`${search.indexer}, ${count}`}
      initiallyOpen={open}
      summary={
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[textStyles.label, { color: palette.text }]}>{search.indexer}</Text>
          <Text style={[textStyles.small, { color: palette.muted }]}>
            <Text style={{ color: search.usable > 0 ? palette.success : palette.muted }}>
              {count}
            </Text>
            {` · ${time}`}
          </Text>
        </View>
      }
    >
      {search.queries.length > 0 && (
        <Text style={[textStyles.small, { color: palette.muted }]}>
          Searched for {search.queries.join(", ")}
        </Text>
      )}
      {search.chosen && (
        <Text style={[textStyles.small, { color: palette.success }]}>
          Downloaded {search.chosen}
        </Text>
      )}
      {search.reasons.map((entry) => (
        <Text key={entry.reason} style={[textStyles.small, { color: palette.text }]}>
          {reason(entry.reason)} <Text style={{ color: palette.muted }}>{entry.count}</Text>
        </Text>
      ))}
      {search.releases.map((release, index) => (
        <View key={`${release.title}:${index}`} style={{ gap: 1, paddingTop: 4 }}>
          <Text
            numberOfLines={2}
            style={[textStyles.small, { color: release.usable ? palette.text : palette.muted }]}
          >
            {release.title}
          </Text>
          <Text style={[textStyles.small, { color: palette.muted }]}>
            {release.usable
              ? `Score ${release.score}`
              : reason(
                  release.reasons.find((code) => !code.endsWith("_matched")) ??
                    release.reasons[0] ??
                    "below_minimum_score",
                )}
            {release.size ? ` · ${formatBytes(release.size)}` : ""}
          </Text>
        </View>
      ))}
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
      request_searches(api, { id: request.id }).then(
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
      {error !== "" && searches && <FloatingError message={error} dismiss={() => setError("")} />}
      {error !== "" && !searches && <Text style={styles.error}>{error}</Text>}
      {searches?.length === 0 && <Text style={styles.muted}>No searches yet.</Text>}
      {searches?.map((search, index) => (
        <SearchEntry key={search.id} search={search} open={index === 0} />
      ))}
      <AssistantHistory api={api} request={request.id} title="AI" />
    </ScrollView>
  );
}
