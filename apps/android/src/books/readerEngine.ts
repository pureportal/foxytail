export type ReaderLocation = {
  locator: string;
  fraction: number;
  atEnd: boolean;
  chapter: string | null;
  chapterIndex: number | null;
  position: string;
};

export type ReaderEngine = {
  turn: (delta: number) => void;
  seek: (fraction: number) => void;
  open: (chapter: number) => void;
  passage: () => { text: string; context: string } | null;
  step: number;
};
