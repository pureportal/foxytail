export const relatedTitleLabels = {
  cast: "Actor",
  crew: "Crew",
  studios: "Studio",
  networks: "Network",
  countries: "Country",
  collection: "Collection",
  original_language: "Language",
} as const;

export type RelatedTitleFilter = {
  field: keyof typeof relatedTitleLabels;
  value: string;
  role?: string;
};

export function readRelatedTitleFilter(encoded: string | null): RelatedTitleFilter | null {
  if (!encoded) return null;
  try {
    const input: unknown = JSON.parse(encoded);
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const { field, value, role } = input as Record<string, unknown>;
    const validText = (text: unknown): text is string =>
      typeof text === "string" &&
      text.trim().length > 0 &&
      [...text].length <= 300 &&
      !/\p{Cc}/u.test(text);
    if (typeof field !== "string" || !Object.hasOwn(relatedTitleLabels, field) || !validText(value))
      return null;
    if (field === "crew" ? !validText(role) : role !== undefined) return null;
    return {
      field: field as RelatedTitleFilter["field"],
      value: value.trim(),
      ...(typeof role === "string" ? { role: role.trim() } : {}),
    };
  } catch {
    return null;
  }
}
