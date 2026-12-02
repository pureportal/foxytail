import type { Library, LibraryFolder, StorageDisk } from "@foxytail/contracts";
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
};

export function holdsKind(library: Library, kind: string) {
  return library.kinds.includes(kind);
}

export function holdsAnyKind(library: Library, kinds: readonly string[]) {
  return kinds.some((kind) => library.kinds.includes(kind));
}

export function destinationLibraries(libraries: Library[], kind: string) {
  return libraries
    .filter((library) => library.available && holdsKind(library, kind))
    .sort((left, right) => left.kinds.length - right.kinds.length);
}

export function displayPath(path: string) {
  if (path.toUpperCase().startsWith("\\\\?\\UNC\\")) return `\\\\${path.slice(8)}`;
  return path.startsWith("\\\\?\\") ? path.slice(4) : path;
}

export function diskLabel(disk: StorageDisk) {
  const free = formatBytes(disk.free_bytes) ?? "0 MB";
  return `${disk.name} · ${free} free of ${formatBytes(disk.total_bytes)}`;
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

export type LibraryRoot = { path: string; folder: LibraryFolder };

export function libraryRoots(libraries: Library[]): LibraryRoot[] {
  const roots = new Map<string, LibraryRoot>();
  for (const folder of libraries.flatMap((library) => library.folders))
    if (!roots.has(folder.root)) roots.set(folder.root, { path: folder.root, folder });
  return [...roots.values()];
}

export function childFolder(parent: string, child: string) {
  const base = parent.replace(/[\\/]+$/, "");
  return base ? `${base}/${child}` : child;
}

export function parentFolder(folder: string) {
  return folder
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .slice(0, -1)
    .join("/");
}
