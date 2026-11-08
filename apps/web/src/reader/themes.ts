import type { ReaderTheme } from "./preferences";

export const readerThemes: Record<
  ReaderTheme,
  { label: string; background: string; color: string; link: string; dark: boolean }
> = {
  light: { label: "Light", background: "#fbfaf7", color: "#1f1d1a", link: "#2156a5", dark: false },
  sepia: { label: "Sepia", background: "#f3ead6", color: "#43341f", link: "#7b4b1d", dark: false },
  dark: { label: "Dark", background: "#1d1d20", color: "#e3ded5", link: "#8ab4f8", dark: true },
  black: { label: "Black", background: "#000000", color: "#c9c9c9", link: "#8ab4f8", dark: true },
};
