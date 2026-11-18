import { ToastAndroid } from "react-native";
import type { SortOrder } from "@foxytail/contracts";
import { isSortOrder } from "@foxytail/features";
import Media from "./specs/NativeMedia";

type Page = "movies" | "series" | "books";
type Sorted = { sort?: string; order?: SortOrder };
type SavedSorts = Record<string, Partial<Record<Page, Sorted>>>;

let savedSorts: Promise<SavedSorts> | null = null;

function parseSorts(value: string | null): SavedSorts {
  const parsed: unknown = value ? JSON.parse(value) : {};
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as SavedSorts)
    : {};
}

function readSorts() {
  savedSorts ??= Media.browsingSorts().then(parseSorts);
  return savedSorts;
}

export class BrowsingMemory {
  private filters = new Map<Page, Sorted>();
  private scope: string;
  constructor(scope: string) {
    this.scope = scope;
  }
  async restore<T extends Sorted>(
    page: Page,
    defaults: T,
    sorts: Readonly<Record<string, unknown>>,
  ): Promise<T> {
    const kept = this.filters.get(page);
    if (kept) return kept as T;
    const saved = (await readSorts())[this.scope]?.[page];
    if (!saved?.sort || !Object.hasOwn(sorts, saved.sort)) return defaults;
    const order = "order" in defaults && isSortOrder(saved.order) ? { order: saved.order } : {};
    return { ...defaults, sort: saved.sort, ...order };
  }
  remember<T extends Sorted>(page: Page, filters: T) {
    this.filters.set(page, filters);
    const { sort, order } = filters;
    if (!sort) return;
    savedSorts = readSorts().then((saved) => {
      const current = saved[this.scope]?.[page];
      if (current?.sort === sort && current.order === order) return saved;
      const next = { ...saved, [this.scope]: { ...saved[this.scope], [page]: { sort, order } } };
      Media.saveBrowsingSorts(JSON.stringify(next)).catch((error: unknown) =>
        ToastAndroid.show(
          error instanceof Error ? error.message : String(error),
          ToastAndroid.SHORT,
        ),
      );
      return next;
    });
  }
}
