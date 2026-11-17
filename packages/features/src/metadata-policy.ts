import type { components } from "@foxytail/contracts";

export type MetadataPolicy = components["schemas"]["Policy"];
export type MetadataSource = components["schemas"]["Source"];

export const metadataPolicySourceLabels: Partial<Record<MetadataSource, string>> = {
  provider: "Provider",
  tags: "Embedded tags",
  nfo: "NFO",
};

export const metadataPolicyFields: Record<string, string> = {
  title: "Title",
  overview: "Overview",
  year: "Year",
  genres: "Genres",
  artist: "Artist",
  album: "Album",
  track: "Track",
  disc: "Disc",
};

export const metadataSourceRanks = ["First choice", "Second choice", "Third choice"] as const;

export function metadataSourceAt(order: MetadataSource[], rank: number) {
  return order[3 - rank];
}

export function chooseMetadataSource(
  order: MetadataSource[],
  rank: number,
  source: MetadataSource,
) {
  const next = [...order];
  const previous = next.indexOf(source);
  [next[previous], next[3 - rank]] = [next[3 - rank], next[previous]];
  return next;
}
