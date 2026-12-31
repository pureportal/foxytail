import type { DiscoverItem } from "@foxytail/contracts";
import type { DiscoverKind } from "./discover.ts";
import { canFollowDiscovered } from "./following.ts";

export type DiscoverActionKey = "play" | "library" | "details" | "request" | "requests" | "follow";

export type DiscoverActionEntry = {
  key: DiscoverActionKey;
  label: string;
  icon: "play" | "library" | "info" | "plus" | "requests" | "bell" | "bellRing";
};

export function discoverActions(
  kind: DiscoverKind,
  item: DiscoverItem,
  { child, followed }: { child: boolean; followed: ReadonlySet<string> },
): DiscoverActionEntry[] {
  const requestable = !item.inLibrary && !item.request && kind !== "books";
  const following = followed.has(item.id);
  const entries: (DiscoverActionEntry | false)[] = [
    Boolean(item.libraryId) && { key: "play", label: "Play", icon: "play" },
    Boolean(item.libraryId) && {
      key: "library",
      label: "Open in library",
      icon: "library",
    },
    { key: "details", label: "Details", icon: "info" },
    requestable && { key: "request", label: "Request", icon: "plus" },
    Boolean(item.request) && {
      key: "requests",
      label: "View requests",
      icon: "requests",
    },
    canFollowDiscovered(kind, item, child) && {
      key: "follow",
      label: following ? "Unfollow" : "Follow",
      icon: following ? "bellRing" : "bell",
    },
  ];
  return entries.filter((entry) => entry !== false);
}
