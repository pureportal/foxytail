import type { Library, LibraryFolder, LibrarySection } from "@foxytail/contracts";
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

export const sectionLabels: Record<LibrarySection, string> = {
  "movies/tv": "Movies › TV",
  "movies/anime": "Movies › Anime",
  "movies/adult": "Movies › Adult",
  "movies/hentai": "Movies › Hentai",
  "series/tv": "Series › TV",
  "series/anime": "Series › Anime",
  "series/adult": "Series › Adult",
  "series/hentai": "Series › Hentai",
  books: "Books",
  music: "Music",
};

export function isStandardLibrary(library: Library) {
  return library.folders.some((folder) => folder.section);
}

export type LibraryRoot = { path: string; folder: LibraryFolder; sections: LibraryFolder[] };

export function libraryRoots(libraries: Library[]): LibraryRoot[] {
  const roots = new Map<string, LibraryRoot>();
  for (const folder of libraries.flatMap((library) => library.folders)) {
    if (!folder.root) continue;
    const root = roots.get(folder.root) ?? { path: folder.root, folder, sections: [] };
    root.sections.push(folder);
    roots.set(folder.root, root);
  }
  return [...roots.values()];
}

export function libraryKindSummary(library: Library) {
  return library.kinds.map((kind) => libraryKindLabels[kind as LibraryKind] ?? kind).join(" · ");
}
