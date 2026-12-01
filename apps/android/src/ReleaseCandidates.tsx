import { useState } from "react";
import { View } from "react-native";
import type { ReleaseCandidate } from "@foxytail/contracts";
import {
  formatBytes,
  packLabel,
  releaseFacts,
  releaseProblems,
  releaseReasonText,
  releaseSelectable,
  scoreLabel,
  signedPoints,
  upgradeGains,
} from "@foxytail/features";
import { Button, Chip, ChipRow, useStyles } from "./controls";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";

type Detail = "score" | "comparison" | null;

function PointRows({ lines }: { lines: { key: string; label: string; value: string }[] }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 2, paddingLeft: 8 }}>
      {lines.map((line) => (
        <View key={line.key} style={[styles.row, { justifyContent: "space-between", gap: 12 }]}>
          <Text style={styles.muted}>{line.label}</Text>
          <Text style={styles.text}>{line.value}</Text>
        </View>
      ))}
    </View>
  );
}

export function RejectionFilter({
  eligible,
  summary,
  value,
  change,
}: {
  eligible: number;
  summary: [string, number][];
  value: string | null;
  change: (code: string | null) => void;
}) {
  if (!summary.length) return null;
  return (
    <ChipRow>
      <Chip title={`${eligible} usable`} selected={!value} action={() => change(null)} />
      {summary.map(([code, count]) => (
        <Chip
          key={code}
          title={`${count} ${releaseReasonText(code).toLowerCase()}`}
          selected={value === code}
          action={() => change(value === code ? null : code)}
        />
      ))}
    </ChipRow>
  );
}

export function ReleaseCandidateRow({
  candidate,
  best,
  busy,
  select,
}: {
  candidate: ReleaseCandidate;
  best: boolean;
  busy: boolean;
  select: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [detail, setDetail] = useState<Detail>(null);
  const { assessment, release } = candidate;
  const problems = releaseProblems(candidate);
  const pack = packLabel(assessment.traits);
  const upgrade = assessment.upgrade;
  const breakdown = assessment.breakdown ?? [];
  const comparable = upgrade && (upgrade.changes.length > 0 || upgrade.bitrate_percent != null);
  const facts = [
    pack &&
      `${pack}${assessment.coverage ? ` · ${assessment.coverage.missing} of ${assessment.coverage.episodes} missing` : ""}`,
    upgrade?.gain && upgradeGains[upgrade.gain],
    formatBytes(release.size),
    ...releaseFacts(assessment.traits),
    !assessment.traits?.languages.length && release.language,
  ].filter((fact): fact is string => Boolean(fact));
  const toggle = (next: Exclude<Detail, null>) => setDetail(detail === next ? null : next);
  return (
    <View
      style={[
        styles.item,
        { gap: 8 },
        best && { borderColor: palette.accentBorder },
        !assessment.eligible && { opacity: 0.7 },
      ]}
    >
      <View style={[styles.row, { gap: 12, flexWrap: "nowrap" }]}>
        <Text style={[styles.section, best && { color: palette.accent }]}>
          {assessment.eligible ? String(assessment.score) : "—"}
        </Text>
        <Text style={[styles.text, { flexShrink: 1 }]}>{release.title}</Text>
      </View>
      <Text style={styles.muted}>{facts.join(" · ")}</Text>
      {problems.length > 0 && (!assessment.eligible || assessment.review_required) && (
        <Text style={[styles.text, !assessment.eligible && { color: palette.danger }]}>
          {problems.map(releaseReasonText).join(" · ")}
        </Text>
      )}
      <View style={[styles.row, { gap: 8 }]}>
        <Button
          primary={best}
          title="Select release"
          disabled={busy || !releaseSelectable(candidate)}
          action={select}
        />
        {breakdown.length > 0 && (
          <Button
            title="Why this score"
            icon={detail === "score" ? "arrowUp" : "arrowDown"}
            selected={detail === "score"}
            action={() => toggle("score")}
          />
        )}
        {comparable && (
          <Button
            title="Compared with your copy"
            icon={detail === "comparison" ? "arrowUp" : "arrowDown"}
            selected={detail === "comparison"}
            action={() => toggle("comparison")}
          />
        )}
      </View>
      {detail === "score" && (
        <PointRows
          lines={breakdown.map((line, index) => ({
            key: `${line.code}:${index}`,
            label: line.label ?? scoreLabel(line.code),
            value: signedPoints(line.points),
          }))}
        />
      )}
      {detail === "comparison" && upgrade && (
        <PointRows
          lines={[
            ...upgrade.changes.map((line) => ({
              key: line.code,
              label: scoreLabel(line.code),
              value: signedPoints(line.points),
            })),
            ...(upgrade.bitrate_percent != null
              ? [{ key: "bitrate", label: "Bitrate", value: `${upgrade.bitrate_percent}%` }]
              : []),
          ]}
        />
      )}
    </View>
  );
}
