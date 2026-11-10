import type { Identity } from "@foxytail/contracts";
import {
  movieFilters,
  movieSearch,
  readCatalogSearch,
  searchString,
  seriesFilters,
  seriesSearch,
  type Screen,
} from "./routes.ts";

type StorageAccess = Pick<Storage, "getItem" | "setItem">;
type ProfileScope = Pick<Identity, "account_id" | "profile_id">;
export const rememberedScreens = ["Library", "Movies", "Series"] as const;

export function browsingScope(origin: string, identity: ProfileScope | null) {
  return identity
    ? `foxytail.browsing.${JSON.stringify([origin, identity.account_id, identity.profile_id])}`
    : null;
}

function browserStorage(): StorageAccess | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readBrowsingPreference(
  scope: string | null,
  name: string,
  storage = browserStorage(),
): string | null {
  if (!scope || !storage) return null;
  try {
    const value = storage.getItem(`${scope}.${name}`);
    return value !== null && value.length <= 4096 ? value : null;
  } catch {
    return null;
  }
}

export function saveBrowsingPreference(
  scope: string | null,
  name: string,
  value: string,
  storage = browserStorage(),
): boolean {
  if (!scope || !storage) return false;
  try {
    storage.setItem(`${scope}.${name}`, value);
    return true;
  } catch {
    return false;
  }
}

export function rememberedSearch(screen: Screen, search: string): string | null {
  if (screen === "Movies") return movieSearch("", { ...movieFilters(search), related: null });
  if (screen === "Series") return seriesSearch("", { ...seriesFilters(search), related: null });
  if (screen === "Library") {
    const { library, view, section, sort } = readCatalogSearch(search);
    return searchString({
      library,
      view: view === "all" ? null : view,
      type: section,
      sort: sort === "added" ? null : sort,
    });
  }
  return null;
}
