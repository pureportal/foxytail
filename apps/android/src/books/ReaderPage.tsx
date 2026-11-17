import { requireNativeComponent, type NativeSyntheticEvent, type ViewProps } from "react-native";

export type ReaderCommand = "previous" | "next" | "menu" | "up" | "down";
export type ReaderSelectAction = "translate" | "explain";

export type ReaderAppearance = {
  size: number;
  spacing: number;
  font: "serif" | "sans";
  color: string;
  selection: string;
  justify: boolean;
  margin: number;
  top: number;
  bottom: number;
  maxWidth: number;
};

type Props = ViewProps & {
  content: string;
  appearance: string;
  language: string;
  page: number;
  anchor: number;
  selectable: boolean;
  assistant: boolean;
  active: boolean;
  onPages: (event: NativeSyntheticEvent<{ starts: number[]; page: number }>) => void;
  onCommand: (event: NativeSyntheticEvent<{ command: ReaderCommand }>) => void;
  onSelect: (
    event: NativeSyntheticEvent<{ action: ReaderSelectAction; text: string; context: string }>,
  ) => void;
};

export const ReaderPage = requireNativeComponent<Props>("FoxytailReaderPage");
