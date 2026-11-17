import type { BookText, BookTextBlock } from "@foxytail/contracts";

const unitLimit = 30_000;

export type TextUnit = {
  section: number;
  first: number;
  before: number;
  blocks: BookTextBlock[];
  offsets: number[];
  text: string;
  content: string;
};

export type TextChapter = { title: string; unit: number };

export type TextBook = {
  units: TextUnit[];
  chapters: TextChapter[];
  blocks: number;
  characters: number;
};

function unit(section: number, first: number, before: number, blocks: BookTextBlock[]): TextUnit {
  const offsets: number[] = [];
  let length = 0;
  for (const block of blocks) {
    offsets.push(length);
    length += block.text.length + 1;
  }
  return {
    section,
    first,
    before,
    blocks,
    offsets,
    text: blocks.map((block) => block.text).join("\n"),
    content: JSON.stringify(blocks.map(({ text, heading }) => ({ text, heading }))),
  };
}

function untitled(blocks: BookTextBlock[]) {
  const text = blocks[0]?.text ?? "";
  return text.length > 60 ? `${text.slice(0, 60).trimEnd()}…` : text;
}

export function textBook(source: BookText): TextBook {
  const units: TextUnit[] = [];
  const chapters: TextChapter[] = [];
  let first = 0;
  let before = 0;
  source.sections.forEach((section, index) => {
    chapters.push({ title: section.title || untitled(section.blocks), unit: units.length });
    let pending: BookTextBlock[] = [];
    let size = 0;
    const flush = () => {
      if (!pending.length) return;
      const next = unit(index, first, before, pending);
      units.push(next);
      first += pending.length;
      before += next.text.length + 1;
      pending = [];
      size = 0;
    };
    for (const block of section.blocks) {
      if (size + block.text.length > unitLimit) flush();
      pending.push(block);
      size += block.text.length + 1;
    }
    flush();
  });
  return { units, chapters, blocks: first, characters: Math.max(1, before) };
}

export function blockAt(target: TextUnit, offset: number) {
  let index = 0;
  while (index + 1 < target.offsets.length && target.offsets[index + 1]! <= offset) index++;
  return index;
}

export function locateBlock(book: TextBook, block: number) {
  const index = Math.max(
    0,
    book.units.findLastIndex((candidate) => candidate.first <= block),
  );
  const target = book.units[index]!;
  return { unit: index, offset: target.offsets[block - target.first] ?? 0 };
}

export function locateFraction(book: TextBook, fraction: number) {
  const position = Math.min(1, Math.max(0, fraction)) * book.characters;
  const index = Math.max(
    0,
    book.units.findLastIndex((candidate) => candidate.before <= position),
  );
  const target = book.units[index]!;
  return { unit: index, offset: Math.max(0, Math.round(position - target.before)) };
}

export function chapterOf(book: TextBook, unitIndex: number) {
  return Math.max(
    0,
    book.chapters.findLastIndex((chapter) => chapter.unit <= unitIndex),
  );
}
