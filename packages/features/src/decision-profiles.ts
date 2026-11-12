import type {
  DecisionRule,
  PackPreference,
  Preference,
  ReleasePolicy,
  RuleCondition,
  RuleField,
  RuleOperator,
  TraitPreferences,
} from "@foxytail/contracts";
import {
  audioLabels,
  codecLabels,
  hdrLabels,
  qualityTierLabels,
  sourceLabels,
} from "./request-progress.ts";

export const mediaLanguages = [
  ["de", "German"],
  ["en", "English"],
  ["fr", "French"],
  ["es", "Spanish"],
  ["it", "Italian"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
  ["pt", "Portuguese"],
  ["ru", "Russian"],
  ["zh", "Chinese"],
  ["nl", "Dutch"],
  ["pl", "Polish"],
  ["sv", "Swedish"],
  ["da", "Danish"],
  ["no", "Norwegian"],
  ["fi", "Finnish"],
  ["tr", "Turkish"],
  ["hi", "Hindi"],
  ["ar", "Arabic"],
] as const;

export const preferenceLevels: { id: Preference; label: string }[] = [
  { id: "block", label: "Block" },
  { id: "avoid", label: "Avoid" },
  { id: "neutral", label: "Neutral" },
  { id: "prefer", label: "Prefer" },
  { id: "require", label: "Require" },
];

export type PreferenceCategory = {
  key: keyof TraitPreferences;
  label: string;
  options: { id: string; label: string; standard: Preference; levels?: Preference[] }[];
};

function options(labels: Record<string, string>, standard: Record<string, Preference> = {}) {
  return Object.entries(labels).map(([id, label]) => ({
    id,
    label,
    standard: standard[id] ?? ("neutral" as Preference),
  }));
}

export const preferenceCategories: PreferenceCategory[] = [
  {
    key: "source",
    label: "Source",
    options: options(sourceLabels, { pre_release: "block" }),
  },
  { key: "codec", label: "Video codec", options: options(codecLabels) },
  {
    key: "hdr",
    label: "Dynamic range",
    options: [{ id: "sdr", label: "SDR", standard: "neutral" }, ...options(hdrLabels)],
  },
  { key: "audio", label: "Audio", options: options(audioLabels) },
  {
    key: "extras",
    label: "Release traits",
    options: [
      { id: "dual_audio", label: "Dual audio", standard: "neutral" },
      { id: "subtitled", label: "Subtitles added by the release", standard: "avoid" },
      { id: "upscaled", label: "Upscaled", standard: "avoid" },
      { id: "poor_audio", label: "Poor audio source", standard: "avoid" },
      {
        id: "dub_only",
        label: "Dub without the original language",
        standard: "avoid",
        levels: ["block", "avoid", "neutral"],
      },
      { id: "hardcoded", label: "Burned-in subtitles", standard: "block" },
      { id: "three_d", label: "3D", standard: "block" },
      { id: "disc_image", label: "Disc image", standard: "block" },
    ],
  },
];

export function preferenceOf(policy: ReleasePolicy, category: PreferenceCategory, id: string) {
  const standard = category.options.find((option) => option.id === id)?.standard ?? "neutral";
  return policy.preferences?.[category.key]?.[id] ?? standard;
}

export function withPreference(
  policy: ReleasePolicy,
  category: PreferenceCategory,
  id: string,
  value: Preference,
): ReleasePolicy {
  const standard = category.options.find((option) => option.id === id)?.standard ?? "neutral";
  const values = { ...policy.preferences?.[category.key] };
  if (value === standard) delete values[id];
  else values[id] = value;
  return { ...policy, preferences: { ...policy.preferences, [category.key]: values } };
}

export const packPreferences: { id: PackPreference; label: string }[] = [
  { id: "automatic", label: "Whatever covers the most" },
  { id: "prefer", label: "Prefer season packs" },
  { id: "episodes_only", label: "Single episodes only" },
  { id: "packs_only", label: "Season packs only" },
];

export const acceptedResolutions = [
  [2160, "4K"],
  [1080, "1080p"],
  [720, "720p"],
  [576, "576p"],
  [480, "480p"],
] as const;

export const ruleFields: { id: RuleField; label: string; values?: Record<string, string> }[] = [
  { id: "title", label: "Release name" },
  { id: "group", label: "Group" },
  { id: "service", label: "Streaming service" },
  { id: "source", label: "Source", values: sourceLabels },
  { id: "codec", label: "Video codec", values: codecLabels },
  { id: "hdr", label: "Dynamic range", values: { sdr: "SDR", ...hdrLabels } },
  { id: "audio", label: "Audio", values: audioLabels },
  { id: "channels", label: "Channels" },
  { id: "language", label: "Language" },
  { id: "edition", label: "Edition" },
  { id: "resolution", label: "Resolution" },
  { id: "size_gb", label: "Size (GB)" },
  { id: "age_hours", label: "Age (hours)" },
];

const numericOperators: RuleOperator[] = ["at_least", "at_most"];
const listOperators: RuleOperator[] = ["is", "is_not"];
const textOperators: RuleOperator[] = ["contains", "not_contains", "is", "is_not", "matches"];

export const ruleOperatorLabels: Record<RuleOperator, string> = {
  contains: "contains",
  not_contains: "does not contain",
  is: "is",
  is_not: "is not",
  at_least: "is at least",
  at_most: "is at most",
  matches: "matches pattern",
};

export function ruleOperators(field: RuleField): RuleOperator[] {
  if (field === "size_gb" || field === "age_hours") return numericOperators;
  if (field === "resolution") return ["is", "is_not", ...numericOperators];
  if (ruleFields.find((entry) => entry.id === field)?.values) return listOperators;
  return textOperators;
}

export function blankCondition(): RuleCondition {
  return { field: "title", operator: "contains", value: "" };
}

export function blankRule(): DecisionRule {
  return {
    name: "",
    enabled: true,
    conditions: [blankCondition()],
    action: { type: "score", points: 100 },
  };
}

export function withConditionField(condition: RuleCondition, field: RuleField): RuleCondition {
  const allowed = ruleOperators(field);
  const values = ruleFields.find((entry) => entry.id === field)?.values;
  return {
    field,
    operator: allowed.includes(condition.operator) ? condition.operator : allowed[0]!,
    value: values ? Object.keys(values)[0]! : "",
  };
}

export function profileSummary(policy: ReleasePolicy) {
  const resolution = policy.target_resolution
    ? policy.target_resolution === 2160
      ? "4K"
      : `${policy.target_resolution}p`
    : null;
  const language = mediaLanguages.find(([code]) => code === policy.language)?.[1] ?? null;
  return [qualityTierLabels[policy.tier ?? "balanced"], resolution, language]
    .filter(Boolean)
    .join(" · ");
}

export function parseReleaseLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = /^(.*?)\s*\|\s*(\d+(?:[.,]\d+)?)\s*(?:gb)?$/i.exec(line);
      return match
        ? { title: match[1]!, size_gb: Number(match[2]!.replace(",", ".")) }
        : { title: line };
    });
}

export function wordList(values: string[] | undefined) {
  return (values ?? []).join(", ");
}

export function parseWordList(value: string) {
  return value
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean);
}

const reasonFormats: [string, string][] = [
  ["rule_rejected:", "Rejected by rule"],
  ["rule_review:", "Needs review by rule"],
];

export function ruleReason(code: string) {
  for (const [prefix, label] of reasonFormats)
    if (code.startsWith(prefix)) return `${label}: ${code.slice(prefix.length)}`;
  return null;
}

export const namingProblemText: Record<string, (detail: string | null | undefined) => string> = {
  unknown_token: (detail) => `{${detail}} is not available here.`,
  unclosed_token: () => "A token is missing its closing }.",
  unbalanced_section: () => "A < section is not closed with >.",
  illegal_character: (detail) => `${detail} cannot be used in file names.`,
  invalid_padding: (detail) => `:${detail} is not valid padding. Use zeros, like {season:00}.`,
  missing_token: (detail) =>
    detail === "episodes"
      ? "Add {episodes}, or {season} and {episode}, outside any < > section."
      : `Add {${detail}} outside any < > section.`,
  path_separator: () => "Folder names cannot contain /. Use / in the file name instead.",
};
