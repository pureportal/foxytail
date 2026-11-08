import type { Library, LibraryFolder } from "@foxytail/contracts";
import { formatBytes } from "./request-progress.ts";

export const libraryKinds = [
  "movie",
  "series",
  "anime",
  "music",
  "book",
  "children",
  "comic",
  "manga",
  "adult",
] as const;
export type LibraryKind = (typeof libraryKinds)[number];

export const libraryKindLabels: Record<LibraryKind, string> = {
  movie: "Movies",
  series: "TV shows",
  anime: "Anime",
  music: "Music",
  book: "Books",
  children: "Children's books",
  comic: "Comics",
  manga: "Manga",
  adult: "Adult",
};

export function holdsKind(library: Library, kind: string) {
  return library.kinds.includes(kind);
}

export function holdsAnyKind(library: Library, kinds: readonly string[]) {
  return kinds.some((kind) => library.kinds.includes(kind));
}

export function destinationLibraries(libraries: Library[], kind: string) {
  return libraries
    .filter((library) => library.managed && library.available && holdsKind(library, kind))
    .sort((left, right) => left.kinds.length - right.kinds.length);
}

export function destinationFolders(library: Library | undefined, kind: string): LibraryFolder[] {
  return (library?.folders ?? []).filter((folder) => folder.kind === kind && folder.available);
}

export function displayPath(path: string) {
  if (path.toUpperCase().startsWith("\\\\?\\UNC\\")) return `\\\\${path.slice(8)}`;
  return path.startsWith("\\\\?\\") ? path.slice(4) : path;
}

export function folderName(folder: LibraryFolder) {
  const path = displayPath(folder.path);
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.slice(-2).join("/") || path;
}

export function folderCapacity(folder: LibraryFolder) {
  if (folder.free_bytes == null) return folder.available ? null : "Offline";
  const free = formatBytes(folder.free_bytes) ?? "0 MB";
  return folder.total_bytes ? `${free} free of ${formatBytes(folder.total_bytes)}` : `${free} free`;
}

export function folderUsage(folder: LibraryFolder) {
  if (folder.free_bytes == null || !folder.total_bytes) return null;
  return Math.min(1, Math.max(0, 1 - folder.free_bytes / folder.total_bytes));
}

export function libraryKindSummary(library: Library) {
  return library.kinds.map((kind) => libraryKindLabels[kind as LibraryKind] ?? kind).join(" · ");
}
