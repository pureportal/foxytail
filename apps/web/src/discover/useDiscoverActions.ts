import { useSyncExternalStore } from "react";
import type { Identity } from "@foxytail/contracts";
import {
  requestDiscovered,
  RequestedTitles,
  type DiscoverActionKey,
  type DiscoverTarget,
  type TitleTarget,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import type { DiscoverBrowsing } from "../DiscoverBrowse";
import { notify } from "../Toasts";
import { discoverViewer } from "./discoverViewer";
import { useFollowedSeries } from "./useFollowedSeries";

export const requestedTitles = new RequestedTitles();

export function useRequestedTitles() {
  return useSyncExternalStore(requestedTitles.subscribe, requestedTitles.getSnapshot);
}

export type DiscoverNavigation = {
  openDiscovered: (target: DiscoverTarget) => void;
  openTitle: (target: TitleTarget) => void;
  playTitle: (target: TitleTarget) => Promise<void>;
  openRequests: () => void;
};

export function useTitleRequest({
  api,
  identity,
  run,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  return (target: DiscoverTarget) =>
    void run(async () => {
      await requestDiscovered(api, target, discoverViewer(identity));
      requestedTitles.add(target.item);
      notify(`${target.item.title} requested`);
    });
}

function libraryTarget({ item }: DiscoverTarget): TitleTarget | null {
  if (!item.libraryId) return null;
  return { type: item.entity === "movie" ? "movie" : "series", id: item.libraryId };
}

export function useDiscoverActions({
  api,
  identity,
  run,
  openDiscovered,
  openTitle,
  playTitle,
  openRequests,
}: DiscoverNavigation & {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const { followed, follow } = useFollowedSeries(api, run, !identity.child);
  const request = useTitleRequest({ api, identity, run });
  const perform: Record<DiscoverActionKey, (target: DiscoverTarget) => void> = {
    play: (target) => {
      const title = libraryTarget(target);
      if (title) void run(() => playTitle(title));
    },
    library: (target) => {
      const title = libraryTarget(target);
      if (title) openTitle(title);
    },
    details: openDiscovered,
    requests: openRequests,
    follow: ({ item }) => follow(item.id, !followed.has(item.id)),
    request,
  };
  const browsing: DiscoverBrowsing = {
    child: identity.child,
    followed,
    open: openDiscovered,
    act: (key, target) => perform[key](target),
  };
  return { browsing, follow };
}
