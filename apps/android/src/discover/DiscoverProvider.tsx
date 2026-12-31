import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ToastAndroid } from "react-native";
import type { DiscoverItem, Identity } from "@foxytail/contracts";
import {
  discoverActions,
  languageTag,
  requestDiscovered,
  RequestedTitles,
  type DiscoverActionKey,
  type DiscoverTarget,
  type DiscoverViewer,
  type TitleTarget,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import type { MenuEntry } from "../ActionMenu";
import { useFollowedSeries } from "./useFollowedSeries";

type Run = (work: () => Promise<void>) => Promise<void>;

type DiscoverNavigation = {
  openDiscovered: (target: DiscoverTarget) => void;
  openTitle: (target: TitleTarget) => void;
  playTitle: (target: TitleTarget) => Promise<void>;
  openRequests: () => void;
};

type DiscoverValue = DiscoverNavigation & {
  run: Run;
  viewer: DiscoverViewer;
  requested: ReadonlySet<string>;
  request: (item: DiscoverItem, work: () => Promise<void>) => void;
  followed: ReadonlySet<string>;
  follow: (id: string, followed: boolean) => void;
  watchFollowed: () => void;
  actions: (target: DiscoverTarget) => MenuEntry[];
};

const DiscoverContext = createContext<DiscoverValue | null>(null);

const locales = [languageTag(Intl.DateTimeFormat().resolvedOptions().locale)];

export function libraryTarget(item: DiscoverItem): TitleTarget | null {
  if (!item.libraryId) return null;
  return { type: item.entity === "movie" ? "movie" : "series", id: item.libraryId };
}

export function DiscoverProvider({
  api,
  identity,
  run,
  children,
  ...navigation
}: DiscoverNavigation & {
  api: Api;
  identity: Identity;
  run: Run;
  children: ReactNode;
}) {
  const { admin, child } = identity;
  const viewer = useMemo(() => ({ admin, locales }), [admin]);
  const store = useMemo(() => new RequestedTitles(), [api, identity.profileId]);
  const requested = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [watched, setWatched] = useState(false);
  const watchFollowed = useCallback(() => setWatched(true), []);
  const { followed, follow } = useFollowedSeries(api, run, watched && !child);
  const request = (item: DiscoverItem, work: () => Promise<void>) =>
    void run(async () => {
      await work();
      store.add(item);
      ToastAndroid.show(`${item.title} requested`, ToastAndroid.SHORT);
    });
  const perform: Record<DiscoverActionKey, (target: DiscoverTarget) => void> = {
    play: ({ item }) => {
      const title = libraryTarget(item);
      if (title) void run(() => navigation.playTitle(title));
    },
    library: ({ item }) => {
      const title = libraryTarget(item);
      if (title) navigation.openTitle(title);
    },
    details: navigation.openDiscovered,
    requests: navigation.openRequests,
    follow: ({ item }) => follow(item.id, !followed.has(item.id)),
    request: (target) => request(target.item, () => requestDiscovered(api, target, viewer)),
  };
  const actions = (target: DiscoverTarget) =>
    discoverActions(target.kind, target.item, { child, followed }).map(({ key, label, icon }) => ({
      title: label,
      icon,
      action: () => perform[key](target),
    }));
  return (
    <DiscoverContext
      value={{
        ...navigation,
        run,
        viewer,
        requested,
        request,
        followed,
        follow,
        watchFollowed,
        actions,
      }}
    >
      {children}
    </DiscoverContext>
  );
}

export function useDiscover() {
  const value = useContext(DiscoverContext);
  if (!value) throw new Error("useDiscover needs a DiscoverProvider");
  const { watchFollowed } = value;
  useEffect(watchFollowed, [watchFollowed]);
  return value;
}
