import { useContentWidth } from "./contentWidth";

export function useCardColumns(cardWidth: number) {
  return Math.max(1, Math.floor(useContentWidth() / cardWidth));
}
