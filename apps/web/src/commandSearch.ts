import type { Api } from "@foxytail/sdk";
import type {
  Book,
  FranchiseSummary,
  Movie,
  MusicRelease,
  TelevisionSeries,
} from "@foxytail/contracts";

export type SearchScope = "all" | "movies" | "series" | "books" | "albums" | "franchises";

export const searchScopes: readonly (readonly [SearchScope, string])[] = [
  ["all", "All"],
  ["movies", "Movies"],
  ["series", "Series"],
  ["books", "Books"],
  ["albums", "Albums"],
  ["franchises", "Franchises"],
];

export type SearchResults = {
  movies: Movie[];
  series: TelevisionSeries[];
  books: Book[];
  albums: MusicRelease[];
  franchises: FranchiseSummary[];
};

export const emptyResults: SearchResults = {
  movies: [],
  series: [],
  books: [],
  albums: [],
  franchises: [],
};

const SCOPED_LIMIT = 20;
const MIXED_LIMIT = 5;

export async function searchCatalog(
  api: Api,
  query: string,
  scope: SearchScope,
): Promise<SearchResults> {
  const limit = scope === "all" ? MIXED_LIMIT : SCOPED_LIMIT;
  const parameters = new URLSearchParams({ query, limit: String(limit) });
  const wanted = (category: Exclude<SearchScope, "all">) => scope === "all" || scope === category;
  const page = async <T>(category: Exclude<SearchScope, "all">, path: string) =>
    wanted(category) ? (await api.request<{ items: T[] }>(`${path}?${parameters}`)).items : [];
  const failSoft = <T>(work: Promise<T[]>) => work.catch(() => [] as T[]);
  const [movies, series, books, albums, franchises] = await Promise.all([
    failSoft(page<Movie>("movies", "/api/v1/movies")),
    failSoft(page<TelevisionSeries>("series", "/api/v1/television/series")),
    failSoft(page<Book>("books", "/api/v1/books")),
    failSoft(page<MusicRelease>("albums", "/api/v1/music/releases")),
    failSoft(
      wanted("franchises")
        ? api
            .request<FranchiseSummary[]>(`/api/v1/franchises?${new URLSearchParams({ query })}`)
            .then((items) => items.slice(0, limit))
        : Promise.resolve([]),
    ),
  ]);
  return { movies, series, books, albums, franchises };
}
