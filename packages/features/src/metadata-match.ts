import type { Integration } from "@foxytail/contracts";

export type MetadataMatchEntity = "movie" | "tv" | "media" | "recording";

const matchedKinds: Record<string, readonly string[]> = {
  tmdb: ["movie", "series", "anime"],
  musicbrainz: ["music"],
  anilist: ["anime"],
};

const referenceLabels: Record<MetadataMatchEntity, string> = {
  movie: "Movie ID",
  tv: "Series ID",
  media: "Series ID",
  recording: "Recording ID",
};

export const metadataLocalePattern = "[A-Za-z0-9]+(-[A-Za-z0-9]+)*";

export function patternMatches(pattern: string, value: string) {
  return new RegExp(`^(?:${pattern})$`).test(value);
}

export function providerReferencePattern(provider: string) {
  return provider === "musicbrainz"
    ? "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
    : "[1-9][0-9]{0,9}";
}

export function metadataMatchProviders(integrations: readonly Integration[], kind: string) {
  return integrations.filter(
    (integration) => integration.enabled && matchedKinds[integration.kind]?.includes(kind),
  );
}

export function metadataMatchEntity(provider: string, kind: string): MetadataMatchEntity {
  if (provider === "musicbrainz") return "recording";
  if (provider === "anilist") return "media";
  return kind === "movie" ? "movie" : "tv";
}

export function metadataReferenceLabel(entity: MetadataMatchEntity) {
  return referenceLabels[entity];
}

export function metadataMatchValid(provider: string, reference: string, locale: string) {
  return (
    patternMatches(providerReferencePattern(provider), reference.trim()) &&
    locale.length >= 2 &&
    locale.length <= 35 &&
    patternMatches(metadataLocalePattern, locale)
  );
}
