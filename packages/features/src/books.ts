import type { Api } from "@foxytail/sdk";
import type {
  ArtworkRef,
  Book,
  BookCategory,
  BookDetail,
  BookFacets,
  BookFile,
  BookPage,
  BookProgress,
  BookSeries,
  BookSeriesPage,
  BookSort,
  BookProgressInput,
  WatchStatus,
} from "@foxytail/contracts";
import { withArtwork } from "./artwork.ts";
import { setTitleFavorite } from "./title-state.ts";

export type BookView = "titles" | "series";

export type BookFilters = {
  category: BookCategory | "";
  library: string;
  author: string;
  series: string;
  genres: readonly string[];
  language: string;
  year: number | null;
  publisher: string;
  status: WatchStatus | "";
  sort: BookSort;
  view: BookView;
};

export const defaultBookFilters: BookFilters = {
  category: "",
  library: "",
  author: "",
  series: "",
  genres: [],
  language: "",
  year: null,
  publisher: "",
  status: "",
  sort: "added",
  view: "titles",
};

export const bookCategoryLabels: Record<BookCategory, string> = {
  book: "Books",
  children: "Children",
  comic: "Comics",
  manga: "Manga",
};

export function isBookKind(kind: string): kind is BookCategory {
  return Object.hasOwn(bookCategoryLabels, kind);
}

export const bookSortLabels: Record<BookSort, string> = {
  title: "A–Z",
  author: "Author",
  series: "Series",
  added: "Recently added",
  recent: "Recently read",
  year_desc: "Newest",
};

export const readingStatusLabels: Record<WatchStatus, string> = {
  unwatched: "Unread",
  in_progress: "Reading",
  watched: "Finished",
};

const formatLabels: Record<string, string> = {
  epub: "EPUB",
  mobi: "MOBI",
  azw: "AZW",
  azw3: "AZW3",
  azw4: "AZW4",
  kfx: "KFX",
  fb2: "FB2",
  fbz: "FB2 (zip)",
  pdf: "PDF",
  cbz: "CBZ",
  cbr: "CBR",
  cb7: "CB7",
  cbt: "CBT",
  djvu: "DjVu",
  txt: "Text",
  rtf: "RTF",
  docx: "Word",
  odt: "ODT",
  lit: "LIT",
  pdb: "PDB",
};

export function bookFormatLabel(format: string) {
  return formatLabels[format] ?? format.toUpperCase();
}

export function activeBookFilterCount(filters: BookFilters) {
  return [
    filters.author,
    filters.series,
    ...filters.genres,
    filters.language,
    filters.year,
    filters.publisher,
    filters.status,
  ].filter(Boolean).length;
}

type BookOrdering = Pick<BookFilters, "series" | "sort">;

function booksByMatch({ series, sort }: BookOrdering, query: string) {
  return query.trim() !== "" && !series && sort === defaultBookFilters.sort;
}

export function bookSortChoices(ordering: BookOrdering, query: string): Record<BookSort, string> {
  return booksByMatch(ordering, query)
    ? { ...bookSortLabels, [ordering.sort]: "Best match" }
    : bookSortLabels;
}

export function bookFilterQuery(filters: BookFilters, query = "") {
  const params = new URLSearchParams();
  if (filters.category) params.set("category", filters.category);
  if (filters.library) params.set("libraryId", filters.library);
  if (filters.author) params.set("author", filters.author);
  if (filters.series) params.set("series", filters.series);
  if (filters.genres.length) params.set("genres", JSON.stringify(filters.genres));
  if (filters.language) params.set("language", filters.language);
  if (filters.year !== null) params.set("year", String(filters.year));
  if (filters.publisher) params.set("publisher", filters.publisher);
  if (filters.status) params.set("status", filters.status);
  if (!booksByMatch(filters, query))
    params.set(
      "sort",
      filters.series && filters.sort === defaultBookFilters.sort ? "series" : filters.sort,
    );
  return params;
}

export function volumeLabel(volume: number | null | undefined) {
  if (volume === null || volume === undefined) return null;
  return `Vol. ${Number.isInteger(volume) ? volume : volume.toFixed(1)}`;
}

export function readingPercent(progress: BookProgress | null | undefined) {
  if (!progress) return null;
  if (progress.finished) return 100;
  return Math.min(99, Math.max(0, Math.round(progress.fraction * 100)));
}

export function plainOverview(text: string) {
  return text
    .replace(/(^|\s)#{1,6}\s+/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|\s)[*•]\s+(?=\S)/g, "$1• ")
    .replace(/^• /, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function bookByline(book: Book) {
  const series = book.series
    ? [book.series, volumeLabel(book.volume)].filter(Boolean).join(" · ")
    : null;
  return [book.authors.slice(0, 2).join(", "), series].filter(Boolean).join(" — ");
}

export function editionFiles(detail: BookDetail, language: string | null) {
  return detail.files.filter((file) => !language || !file.language || file.language === language);
}

type Readable = (file: BookFile) => boolean;

const readableInBrowser: Readable = (file) => file.available && file.reader !== "download";

export function readableFiles(
  detail: BookDetail,
  language: string | null,
  readable: Readable = readableInBrowser,
) {
  return editionFiles(detail, language).filter(readable);
}

export function preferredLanguage(detail: BookDetail, wanted: readonly string[]) {
  const { languages, progress } = detail.book;
  const reading = detail.files.find((file) => file.id === progress?.fileId)?.language;
  return (
    [reading, ...wanted].find((language) => language && languages.includes(language)) ??
    languages[0] ??
    null
  );
}

export function preferredFile(
  detail: BookDetail,
  language: string | null,
  readable: Readable = readableInBrowser,
): BookFile | null {
  const files = readableFiles(detail, language, readable);
  const reading = (file: BookFile) => file.id === detail.book.progress?.fileId;
  const matches = (file: BookFile) => (file.language ?? null) === language;
  return (
    files.find((file) => reading(file) && matches(file)) ??
    files.find(matches) ??
    files.find(reading) ??
    files[0] ??
    null
  );
}

export function bookEditions(detail: BookDetail, readable: Readable = readableInBrowser) {
  return detail.book.languages.flatMap((language) => {
    const file = preferredFile(detail, language, readable);
    return file ? [{ language, file }] : [];
  });
}

export function resumeLocator(progress: BookProgress | null | undefined, file: BookFile) {
  return progress && !progress.finished && progress.fileId === file.id ? progress.locator : null;
}

export function bookFileUrl(book: string, file: string, download = false) {
  return `/api/v1/books/${encodeURIComponent(book)}/files/${encodeURIComponent(file)}${download ? "?download=true" : ""}`;
}

export function bookPageUrl(book: string, file: string, page: number) {
  return `/api/v1/books/${encodeURIComponent(book)}/files/${encodeURIComponent(file)}/pages/${page}`;
}

export function saveBookProgress(api: Api, book: string, progress: BookProgressInput) {
  return api.request<BookProgress>(
    `/api/v1/books/${encodeURIComponent(book)}/progress`,
    "PUT",
    progress,
    { keepalive: true },
  );
}

type State = {
  books: Book[];
  series: BookSeries[];
  reading: Book[];
  cursor: string | null;
  seriesCursor: string | null;
  facets: BookFacets;
  selected: BookDetail | null;
  related: Book[];
  query: string;
  filters: BookFilters;
  loading: boolean;
  failed: boolean;
  busy: boolean;
};

const RELATED_LIMIT = 13;

const empty = (): State => ({
  books: [],
  series: [],
  reading: [],
  cursor: null,
  seriesCursor: null,
  facets: { categories: [], authors: [], genres: [], languages: [], years: [] },
  selected: null,
  related: [],
  query: "",
  filters: defaultBookFilters,
  loading: false,
  failed: false,
  busy: false,
});

function withProgress(book: Book, id: string, progress: BookProgress | null): Book {
  return book.id === id ? { ...book, progress } : book;
}

export class Books {
  private state = empty();
  private generation = 0;
  private listeners = new Set<() => void>();
  private api: Api;
  constructor(api: Api) {
    this.api = api.sessionClient();
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private publish(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }
  clear() {
    this.generation++;
    this.state = empty();
    this.listeners.forEach((listener) => listener());
  }
  close() {
    this.generation++;
    this.publish({ selected: null, related: [], loading: false, busy: false });
  }
  private async read(work: (generation: number) => Promise<void>) {
    const generation = this.generation;
    this.publish({ loading: true, failed: false });
    try {
      await work(generation);
    } catch (error) {
      if (generation !== this.generation) return;
      this.publish({ failed: true });
      throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }
  private listPath(cursor?: string | null) {
    const params = bookFilterQuery(this.state.filters, this.state.query);
    params.set("query", this.state.query);
    if (cursor) params.set("cursor", cursor);
    return `/api/v1/books?${params}`;
  }
  private seriesPath(cursor?: string | null) {
    const params = new URLSearchParams({ query: this.state.query });
    if (this.state.filters.category) params.set("category", this.state.filters.category);
    if (this.state.filters.library) params.set("libraryId", this.state.filters.library);
    if (cursor) params.set("cursor", cursor);
    return `/api/v1/book-series?${params}`;
  }
  async loadFacets(category: BookCategory | "", library: string) {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (library) params.set("libraryId", library);
    const facets = await this.api.request<BookFacets>(`/api/v1/books/facets?${params}`);
    this.publish({ facets });
  }
  async loadReading(category: BookCategory | "") {
    const params = new URLSearchParams({ status: "in_progress", sort: "recent", limit: "20" });
    if (category) params.set("category", category);
    const page = await this.api.request<BookPage>(`/api/v1/books?${params}`);
    this.publish({ reading: page.items });
  }
  refresh(query = this.state.query, filters = this.state.filters) {
    this.generation++;
    this.publish({
      query,
      filters,
      books: [],
      series: [],
      cursor: null,
      seriesCursor: null,
      selected: null,
      related: [],
    });
    return this.read(async (generation) => {
      if (filters.view === "series" && !filters.series) {
        const page = await this.api.request<BookSeriesPage>(this.seriesPath());
        if (generation === this.generation)
          this.publish({ series: page.items, seriesCursor: page.nextCursor ?? null });
        return;
      }
      const page = await this.api.request<BookPage>(this.listPath());
      if (generation === this.generation)
        this.publish({ books: page.items, cursor: page.nextCursor ?? null });
    });
  }
  more() {
    const { cursor, seriesCursor, loading, busy } = this.state;
    if ((!cursor && !seriesCursor) || loading || busy) return Promise.resolve();
    return this.read(async (generation) => {
      if (seriesCursor) {
        const page = await this.api.request<BookSeriesPage>(this.seriesPath(seriesCursor));
        if (generation === this.generation)
          this.publish({
            series: [...this.state.series, ...page.items],
            seriesCursor: page.nextCursor ?? null,
          });
        return;
      }
      const page = await this.api.request<BookPage>(this.listPath(cursor));
      if (generation === this.generation)
        this.publish({
          books: [...this.state.books, ...page.items],
          cursor: page.nextCursor ?? null,
        });
    });
  }
  async select(id: string) {
    this.generation++;
    if (this.state.selected?.book.id !== id) this.publish({ selected: null, related: [] });
    await this.read(async (generation) => {
      const detail = await this.api.request<BookDetail>(`/api/v1/books/${encodeURIComponent(id)}`);
      const author = detail.book.authors[0];
      if (generation !== this.generation) return;
      const written = author ? await this.writtenBy(author) : [];
      if (generation === this.generation)
        this.publish({
          selected: detail,
          related: written
            .filter(
              (book) =>
                book.id !== id && !(detail.book.series && book.series === detail.book.series),
            )
            .slice(0, RELATED_LIMIT - 1),
        });
    });
  }
  private async writtenBy(author: string) {
    const params = new URLSearchParams({ author, sort: "year_desc", limit: String(RELATED_LIMIT) });
    return (await this.api.request<BookPage>(`/api/v1/books?${params}`)).items;
  }
  private progressChanged(id: string, progress: BookProgress | null) {
    const selected = this.state.selected;
    this.publish({
      books: this.state.books.map((book) => withProgress(book, id, progress)),
      reading: progress
        ? this.state.reading.map((book) => withProgress(book, id, progress))
        : this.state.reading.filter((book) => book.id !== id),
      related: this.state.related.map((book) => withProgress(book, id, progress)),
      selected: selected
        ? {
            ...selected,
            book: withProgress(selected.book, id, progress),
            volumes: selected.volumes.map((book) => withProgress(book, id, progress)),
          }
        : null,
    });
  }
  private async mutation(work: () => Promise<void>) {
    if (this.state.busy) return;
    this.publish({ busy: true });
    try {
      await work();
    } finally {
      this.publish({ busy: false });
    }
  }
  markFinished(book: Book, finished: boolean) {
    return this.mutation(async () => {
      if (!finished) {
        await this.api.request(`/api/v1/books/${encodeURIComponent(book.id)}/progress`, "DELETE");
        this.progressChanged(book.id, null);
        return;
      }
      const progress = await saveBookProgress(this.api, book.id, {
        locator: book.progress?.locator ?? "",
        fraction: 1,
        finished: true,
      });
      this.progressChanged(book.id, progress);
    });
  }
  setFavorite(book: Book, favorite: boolean) {
    return this.mutation(async () => {
      await setTitleFavorite(this.api, { type: "book", id: book.id }, favorite);
      const patch = (entry: Book) => (entry.id === book.id ? { ...entry, favorite } : entry);
      const selected = this.state.selected;
      this.publish({
        books: this.state.books.map(patch),
        reading: this.state.reading.map(patch),
        related: this.state.related.map(patch),
        selected: selected
          ? { ...selected, book: patch(selected.book), volumes: selected.volumes.map(patch) }
          : null,
      });
    });
  }
  updateProgress(id: string, progress: BookProgress) {
    this.progressChanged(id, progress);
  }
  updateArtwork(id: string, artwork: ArtworkRef | null) {
    const selected = this.state.selected;
    this.publish({
      books: this.state.books.map((book) => withArtwork(book, id, artwork)),
      related: this.state.related.map((book) => withArtwork(book, id, artwork)),
      selected: selected ? { ...selected, book: withArtwork(selected.book, id, artwork) } : null,
    });
  }
}
