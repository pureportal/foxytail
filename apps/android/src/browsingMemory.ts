import { ToastAndroid } from "react-native";
import Media from "./specs/NativeMedia";

type Page = "movies" | "series" | "books";
type Sorted = { sort?: string };
type SavedSorts = Record<string, Partial<Record<Page, string>>>;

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
    sorts: Readonly<Record<string, string>>,
  ): Promise<T> {
    const kept = this.filters.get(page);
    if (kept) return kept as T;
    const sort = (await readSorts())[this.scope]?.[page];
    return sort && Object.hasOwn(sorts, sort) ? { ...defaults, sort } : defaults;
  }
  remember<T extends Sorted>(page: Page, filters: T) {
    this.filters.set(page, filters);
    const sort = filters.sort;
    if (!sort) return;
    savedSorts = readSorts().then((saved) => {
      if (saved[this.scope]?.[page] === sort) return saved;
      const next = { ...saved, [this.scope]: { ...saved[this.scope], [page]: sort } };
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
