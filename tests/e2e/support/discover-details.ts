import type { DiscoverDetails, TitleDetails } from "../../../packages/contracts/src/index.ts";

const title: TitleDetails = {
  overview: null,
  tagline: null,
  genres: [],
  keywords: [],
  releaseDate: null,
  homeReleaseDate: null,
  runtime: null,
  certification: null,
  minimumAge: null,
  rating: null,
  ratings: [],
  votes: null,
  status: null,
  originalTitle: null,
  originalLanguage: null,
  studios: [],
  networks: [],
  countries: [],
  collection: null,
  seasons: null,
  episodes: null,
  trailer: null,
  cast: [],
  crew: [],
};

export function discoverDetails(
  integrationId: string,
  facts: Partial<TitleDetails> = {},
  extra: Partial<DiscoverDetails> = {},
): DiscoverDetails {
  return {
    integrationId,
    item: null,
    title: { ...title, ...facts },
    pages: null,
    volumes: null,
    seasons: [],
    languages: [],
    similar: [],
    ...extra,
  };
}
