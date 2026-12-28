import { languageName } from "./playback-tracks.ts";

export const relatedTitleLabels = {
  studios: "Studio",
  networks: "Network",
  countries: "Country",
  collection: "Collection",
  original_language: "Language",
} as const;

export type RelatedTitleFilter = {
  field: keyof typeof relatedTitleLabels;
  value: string;
};

export function relatedTitleText({ field, value }: RelatedTitleFilter) {
  return field === "original_language" ? languageName(value) || value : value;
}

export function readRelatedTitleFilter(encoded: string | null): RelatedTitleFilter | null {
  if (!encoded) return null;
  try {
    const input: unknown = JSON.parse(encoded);
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const { field, value } = input as Record<string, unknown>;
    const validText = (text: unknown): text is string =>
      typeof text === "string" &&
      text.trim().length > 0 &&
      [...text].length <= 300 &&
      !/\p{Cc}/u.test(text);
    if (typeof field !== "string" || !Object.hasOwn(relatedTitleLabels, field) || !validText(value))
      return null;
    return { field: field as RelatedTitleFilter["field"], value: value.trim() };
  } catch {
    return null;
  }
}
