export type MetadataFieldInput = "text" | "number" | "textarea" | "list";

export type MetadataField = {
  key: string;
  label: string;
  input: MetadataFieldInput;
  max: number;
};

export type MetadataDraft = { title: string; values: Record<string, string | string[]> };

type Metadata = { [key: string]: unknown };

const year: MetadataField = { key: "year", label: "Year", input: "number", max: 9999 };
const genres: MetadataField = { key: "genres", label: "Genres", input: "list", max: 40 };
const overview: MetadataField = {
  key: "overview",
  label: "Overview",
  input: "textarea",
  max: 16000,
};

export function metadataFields(kind: string, metadata: Metadata): MetadataField[] {
  if (kind === "music")
    return [
      { key: "artist", label: "Artist", input: "text", max: 300 },
      { key: "album", label: "Album", input: "text", max: 300 },
      { key: "track", label: "Track", input: "text", max: 32 },
      { key: "disc", label: "Disc", input: "text", max: 32 },
      year,
    ];
  if (kind === "movie")
    return [
      year,
      ...(metadata.extra_type
        ? []
        : [{ key: "edition", label: "Edition", input: "text", max: 120 } as const]),
      genres,
      overview,
    ];
  return [year, genres, overview];
}

function listValue(value: unknown) {
  if (Array.isArray(value))
    return value.filter((entry): entry is string => typeof entry === "string");
  return typeof value === "string" && value.trim() ? [value.trim()] : [];
}

export function metadataDraft(
  record: { title: string; metadata: Metadata },
  fields: readonly MetadataField[],
): MetadataDraft {
  return {
    title: record.title,
    values: Object.fromEntries(
      fields.map((field) => {
        const value = record.metadata[field.key];
        return [
          field.key,
          field.input === "list"
            ? listValue(value)
            : typeof value === "string" || typeof value === "number"
              ? String(value)
              : "",
        ];
      }),
    ),
  };
}

export function metadataChanged(left: MetadataDraft, right: MetadataDraft) {
  return JSON.stringify(left) !== JSON.stringify(right);
}

export function metadataPatch(
  metadata: Metadata,
  fields: readonly MetadataField[],
  draft: MetadataDraft,
): Metadata {
  const patched = { ...metadata };
  for (const field of fields) {
    const value = draft.values[field.key];
    if (Array.isArray(value)) {
      if (value.length) patched[field.key] = value;
      else delete patched[field.key];
      continue;
    }
    const text = (value ?? "").trim();
    if (!text) delete patched[field.key];
    else patched[field.key] = field.input === "number" ? Number(text) : text;
  }
  return patched;
}

export function addListValue(values: readonly string[], value: string, limit: number): string[] {
  const text = value.trim();
  if (
    !text ||
    values.length >= limit ||
    values.some((entry) => entry.toLowerCase() === text.toLowerCase())
  )
    return [...values];
  return [...values, text.slice(0, 120)];
}

export const metadataSourceLabels: Record<string, string> = {
  file: "Filename",
  tags: "Embedded tags",
  nfo: "NFO",
  user: "Your edits",
  provider: "Provider",
};

export function metadataSourceLabel(provenance: unknown) {
  const { source, provider } = (provenance ?? {}) as { source?: string; provider?: string };
  if (!source) return null;
  if (source === "provider")
    return (
      { tmdb: "TMDB", musicbrainz: "MusicBrainz", anilist: "AniList" }[provider ?? ""] ?? "Provider"
    );
  return metadataSourceLabels[source] ?? source;
}

const kindLabels: Record<string, string> = {
  movie: "Movie",
  series: "Episode",
  anime: "Anime episode",
  music: "Track",
  book: "Book",
};

export function metadataKindLabel(kind: string) {
  return kindLabels[kind] ?? kind;
}

export function metadataOverridden(provenance: unknown) {
  return (provenance as { source?: string } | undefined)?.source === "user";
}

export function metadataLocksChanged(locks: readonly string[], saved: readonly string[]) {
  return JSON.stringify([...locks].sort()) !== JSON.stringify([...saved].sort());
}

export function metadataLock(locks: readonly string[], field: string, locked: boolean) {
  return locked ? [...new Set([...locks, field])] : locks.filter((entry) => entry !== field);
}

export function metadataSources(
  provenance: { [key: string]: unknown },
  fields: readonly MetadataField[],
) {
  return [{ key: "title", label: "Title" }, ...fields].flatMap((field) => {
    const source = metadataSourceLabel(provenance[field.key]);
    return source ? [{ key: field.key, label: field.label, source }] : [];
  });
}
