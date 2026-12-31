import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { ai_history, type Api } from "@foxytail/sdk";
import {
  assistantAttemptLabels,
  assistantDayLabel,
  assistantDays,
  assistantProviderName,
  assistantRunOutcome,
  assistantRunSeconds,
  assistantTaskLabels,
  formatAssistantSeconds,
  message,
  type AssistantRun,
  type AssistantTask,
} from "@foxytail/features";
import { ErrorNotice } from "./Notices";
import { Text } from "./ThemedText";
import { Choice } from "./Choice";
import { Button, Chip, ChipRow, useStyles } from "./controls";
import { Disclosure } from "./Disclosure";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const taskOptions = [
  { id: "" as const, label: "All tasks" },
  ...(Object.keys(assistantTaskLabels) as AssistantTask[]).map((id) => ({
    id,
    label: assistantTaskLabels[id],
  })),
];

function clock(value: string) {
  return new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function RunDetails({ run }: { run: AssistantRun }) {
  const palette = usePalette();
  return (
    <>
      {run.summary && (
        <Text style={[textStyles.small, { color: palette.text }]}>{run.summary}</Text>
      )}
      {run.attempts.map((attempt, index) => (
        <Text key={index} style={[textStyles.small, { color: palette.muted }]}>
          {[
            assistantProviderName(attempt.provider),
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
    </>
  );
}

function RunEntry({ runs }: { runs: AssistantRun[] }) {
  const palette = usePalette();
  const [run] = runs;
  const outcome = assistantRunOutcome(run);
  const seconds = assistantRunSeconds(run);
  const repeated = runs.length > 1;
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
            {assistantTaskLabels[run.task]}
            {seconds !== null && ` · ${formatAssistantSeconds(seconds)}`} ·{" "}
            <Text style={{ color }}>{outcome.label}</Text> · {repeated && `${runs.length}× · `}
            {clock(run.created_at)}
          </Text>
        </View>
      }
    >
      {repeated ? (
        runs.map((entry) => (
          <View key={entry.id} style={{ gap: 2 }}>
            <Text style={[textStyles.label, { color: palette.text }]}>
              {clock(entry.created_at)}
            </Text>
            <RunDetails run={entry} />
          </View>
        ))
      ) : (
        <RunDetails run={run} />
      )}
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
  const [task, setTask] = useState<AssistantTask | "">("");
  const [error, setError] = useState("");
  const load = useCallback(
    async (before: string | null, refreshing = false) => {
      const page = await ai_history(api, {
        failed,
        ...(task ? { task } : {}),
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
    [api, failed, task, request],
  );
  const filtered = failed || task !== "";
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
          <Choice label="Task" chip options={taskOptions} value={task} change={setTask} />
        </ChipRow>
      )}
      {error !== "" && <ErrorNotice message={error} dismiss={() => setError("")} />}
      {runs && runs.length === 0 && !filtered && <Text style={styles.muted}>Nothing yet.</Text>}
      {runs && runs.length === 0 && filtered && (
        <View style={{ gap: 8, alignItems: "flex-start" }}>
          <Text style={styles.muted}>Nothing matches.</Text>
          <Button
            title="Show all"
            action={() => {
              setFailed(false);
              setTask("");
            }}
          />
        </View>
      )}
      {runs &&
        assistantDays(runs).map(({ day, groups }) => (
          <View key={day} style={{ gap: 8 }}>
            <Text accessibilityRole="header" style={styles.label}>
              {assistantDayLabel(day)}
            </Text>
            {groups.map((group) => (
              <RunEntry key={group.key} runs={group.runs} />
            ))}
          </View>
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
