import type { IconName } from "./Icon";
import type { Screen } from "./routes";

export type Destination = readonly [Screen, IconName];

export const navigationGroups: ReadonlyArray<{
  label: string | null;
  destinations: readonly Destination[];
}> = [
  { label: null, destinations: [["Home", "home"]] },
  {
    label: "Media",
    destinations: [
      ["Movies", "movies"],
      ["Series", "series"],
      ["Music", "music"],
      ["Books", "book"],
      ...(import.meta.env.FOXYTAIL_CHANNEL === "web" ? [["YouTube", "youtube"] as const] : []),
    ],
  },
  {
    label: "Explore",
    destinations: [
      ["Ask AI", "sparkles"],
      ["Discover", "discover"],
      ["Coming up", "calendar"],
      ["Requests", "requests"],
      ["Downloads", "download"],
    ],
  },
  {
    label: "Saved",
    destinations: [
      ["Collections", "collections"],
      ["Offline", "offline"],
    ],
  },
];

export const settingsDestination: Destination = ["Settings", "settings"];

export const grownUpScreens: readonly Screen[] = ["Discover", "Requests", "YouTube", "Coming up"];

export const tabBarScreens: readonly Screen[] = ["Home", "Movies", "Series", "Discover"];
