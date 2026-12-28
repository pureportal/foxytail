import { list_franchises, search_people, type Api } from "@foxytail/sdk";
import type {
  Book,
  FranchiseSummary,
  Movie,
  MusicRelease,
  PersonSummary,
  TelevisionSeries,
} from "@foxytail/contracts";

export type CatalogSearchScope =
  | "all"
  | "movies"
  | "series"
  | "people"
  | "books"
  | "albums"
  | "franchises";

export const catalogSearchScopes: readonly (readonly [CatalogSearchScope, string])[] = [
  ["all", "All"],
  ["movies", "Movies"],
  ["series", "Series"],
  ["people", "People"],
  ["books", "Books"],
  ["albums", "Albums"],
  ["franchises", "Franchises"],
];

export type CatalogSearchResults = {
  movies: Movie[];
  series: TelevisionSeries[];
  people: PersonSummary[];
  books: Book[];
  albums: MusicRelease[];
  franchises: FranchiseSummary[];
};

export const emptyCatalogSearch: CatalogSearchResults = {
  movies: [],
  series: [],
  people: [],
  books: [],
  albums: [],
  franchises: [],
};

const SCOPED_LIMIT = 20;
const MIXED_LIMIT = 5;

export async function searchCatalog(
  api: Api,
  query: string,
  scope: CatalogSearchScope,
): Promise<CatalogSearchResults> {
  const limit = scope === "all" ? MIXED_LIMIT : SCOPED_LIMIT;
  const parameters = new URLSearchParams({ query, limit: String(limit) });
  const wanted = (category: Exclude<CatalogSearchScope, "all">) =>
    scope === "all" || scope === category;
  const page = async <T>(category: Exclude<CatalogSearchScope, "all">, path: string) =>
    wanted(category) ? (await api.request<{ items: T[] }>(`${path}?${parameters}`)).items : [];
  const failSoft = <T>(work: Promise<T[]>) => work.catch(() => [] as T[]);
  const [movies, series, people, books, albums, franchises] = await Promise.all([
    failSoft(page<Movie>("movies", "/api/v1/movies")),
    failSoft(page<TelevisionSeries>("series", "/api/v1/series")),
    failSoft(
      wanted("people")
        ? search_people(api, { query, limit }).then((page) => page.items)
        : Promise.resolve([]),
    ),
    failSoft(page<Book>("books", "/api/v1/books")),
    failSoft(page<MusicRelease>("albums", "/api/v1/albums")),
    failSoft(
      wanted("franchises")
        ? list_franchises(api, { query, limit }).then((page) => page.items)
        : Promise.resolve([]),
    ),
  ]);
  return { movies, series, people, books, albums, franchises };
}

export function personTitleCount({ titleCount }: PersonSummary) {
  return `${titleCount} ${titleCount === 1 ? "title" : "titles"}`;
}
