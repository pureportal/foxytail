import type { Api } from "@foxytail/sdk";
import type { Book, BookFile } from "@foxytail/contracts";
import type { ReaderPreferences } from "./preferences";

export type ContentsEntry = { label: string; target: string; depth: number };

export type ReaderLocation = {
  fraction: number;
  locator: string;
  position: string;
  chapter: string | null;
  atEnd: boolean;
};

export type ReaderSelection = {
  text: string;
  context: string;
  left: number;
  top: number;
  bottom: number;
};

export type ReaderEngine = {
  turn: (side: "left" | "right") => void;
  step: (delta: 1 | -1) => void;
  seek: (fraction: number) => void;
  open: (target: string) => void;
  deselect?: () => void;
};

export type EngineProps = {
  api: Api;
  book: Book;
  file: BookFile;
  locator: string | null;
  fraction: number;
  preferences: ReaderPreferences;
  direction: "ltr" | "rtl";
  onReady: (engine: ReaderEngine) => void;
  onLocation: (location: ReaderLocation) => void;
  onContents: (entries: ContentsEntry[]) => void;
  onKey: (event: KeyboardEvent) => void;
  onCenterTap: () => void;
  onSelection: (selection: ReaderSelection | null) => void;
  onError: (message: string) => void;
};

export function tapSide(x: number, width: number) {
  if (x < width * 0.3) return "left" as const;
  if (x > width * 0.7) return "right" as const;
  return "center" as const;
}
