import path from "node:path";

const sections = {
  movie: ["Movies", "TV"],
  series: ["Series", "TV"],
  anime: ["Series", "Anime"],
  music: ["Music"],
  book: ["Books", "Books"],
  children: ["Books", "Children"],
  comic: ["Books", "Comics"],
  manga: ["Books", "Manga"],
  adult: ["Movies", "Adult"],
} as const;

export type SectionKind = keyof typeof sections;

export function sectionFolder(root: string, kind: SectionKind) {
  return path.join(root, ...sections[kind]);
}

export function containerSectionFolder(root: string, kind: SectionKind) {
  return path.posix.join(root, ...sections[kind]);
}
