import type { components } from "@foxytail/contracts";

export type ArtworkRefreshStatus = components["schemas"]["ArtworkRefreshStatus"];

export const artworkRefreshIntervals: readonly (readonly [number, string])[] = [
  [7, "Every week"],
  [30, "Every month"],
  [90, "Every 3 months"],
  [365, "Every year"],
  [0, "Never"],
];

export function artworkRefreshedLabel(refreshedAt: string | null | undefined, now = Date.now()) {
  if (!refreshedAt) return null;
  const time = Date.parse(refreshedAt);
  if (!Number.isFinite(time)) return null;
  const days = Math.floor((now - time) / 86_400_000);
  if (days <= 0) return "Updated today";
  if (days === 1) return "Updated yesterday";
  if (days < 60) return `Updated ${days} days ago`;
  return `Updated ${new Date(time).toLocaleDateString()}`;
}
