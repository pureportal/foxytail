import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { ai_history, type Api } from "@foxytail/sdk";
import {
  assistantAttemptLabels,
  assistantProviderNames,
  assistantRunOutcome,
  assistantTaskLabels,
  formatAssistantSeconds,
  message,
  type AssistantRun,
} from "@foxytail/features";
import { Text } from "./ThemedText";
import { Button, Chip, ChipRow, useStyles } from "./controls";
import { Disclosure } from "./Disclosure";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

function RunEntry({ run }: { run: AssistantRun }) {
  const palette = usePalette();
  const outcome = assistantRunOutcome(run);
  const time = new Date(run.created_at).toLocaleString(undefined, {
    dateStyle: "short",
    timeStyle: "short",
  });
  const color =
    outcome.status === "failed"
      ? palette.danger
      : outcome.status === "done"
        ? palette.success
        : outcome.status === "running" || outcome.status === "waiting"
          ? palette.warning
          : palette.muted;
  return (
    <Disclosure
      label={`${assistantTaskLabels[run.task]}, ${run.title}`}
      summary={
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={[textStyles.label, { color: palette.text }]}>
            {run.title}
          </Text>
          <Text style={[textStyles.small, { color: palette.muted }]}>
            {assistantTaskLabels[run.task]} · <Text style={{ color }}>{outcome.label}</Text> ·{" "}
            {time}
          </Text>
        </View>
      }
    >
      {run.summary && (
        <Text style={[textStyles.small, { color: palette.text }]}>{run.summary}</Text>
      )}
      {run.attempts.map((attempt, index) => (
        <Text key={index} style={[textStyles.small, { color: palette.muted }]}>
          {[
            assistantProviderNames[attempt.provider],
            attempt.model,
            assistantAttemptLabels[attempt.status],
            formatAssistantSeconds(attempt.duration_ms / 1000),
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      ))}
      {run.sources.map((source, index) => (
        <Text key={`${index}:${source.url}`} style={[textStyles.small, { color: palette.accent }]}>
          {source.title}
        </Text>
      ))}
    </Disclosure>
  );
}

export function AssistantHistory({
  api,
  request,
  title = "History",
}: {
  api: Api;
  request?: string;
  title?: string;
}) {
  const styles = useStyles();
  const [runs, setRuns] = useState<AssistantRun[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(
    async (before: string | null, refreshing = false) => {
      const page = await ai_history(api, {
        failed,
        ...(before ? { before } : {}),
        ...(request ? { request } : {}),
      });
      setError("");
      setRuns((current) => {
        if (before && current) return [...current, ...page.runs];
        const oldest = page.runs.at(-1)?.created_at;
        if (!refreshing || !current || !oldest) return page.runs;
        return [...page.runs, ...current.filter((run) => run.created_at < oldest)];
      });
      if (!refreshing) setNext(page.next ?? null);
    },
    [api, failed, request],
  );
  useEffect(() => {
    setRuns(null);
    load(null).catch((failure: unknown) => setError(message(failure)));
    const timer = setInterval(() => void load(null, true).catch(() => undefined), 20_000);
    return () => clearInterval(timer);
  }, [load]);
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={styles.section}>
        {title}
      </Text>
      {!request && (
        <ChipRow>
          <Chip title="All" selected={!failed} action={() => setFailed(false)} />
          <Chip title="Failed" selected={failed} action={() => setFailed(true)} />
        </ChipRow>
      )}
      {error !== "" && <Text style={styles.error}>{error}</Text>}
      {runs && runs.length === 0 && <Text style={styles.muted}>Nothing yet.</Text>}
      {runs?.map((run) => (
        <RunEntry key={run.id} run={run} />
      ))}
      {next && (
        <Button
          title="Show older"
          action={() => void load(next).catch((failure: unknown) => setError(message(failure)))}
        />
      )}
    </View>
  );
}
