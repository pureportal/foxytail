import type { Integration } from "@foxytail/contracts";
import {
  create_integration,
  set_integration_enabled,
  update_integration,
  type Api,
} from "@foxytail/sdk";
import { integrationUrl } from "./integration-address.ts";

export type MetadataProviderKind =
  | "tmdb"
  | "omdb"
  | "mdblist"
  | "anilist"
  | "musicbrainz"
  | "openlibrary";

export type MetadataProvider = {
  kind: MetadataProviderKind;
  name: string;
  detail: string;
  url: string;
  keyUrl?: string;
};

export type MetadataProviderDraft = {
  url: string;
  secret: string;
  cacheHours: string;
  contact: string;
};

export const metadataProviders: MetadataProvider[] = [
  {
    kind: "omdb",
    name: "OMDb",
    detail: "IMDb, Rotten Tomatoes, Metacritic",
    url: "https://www.omdbapi.com",
    keyUrl: "https://www.omdbapi.com/apikey.aspx",
  },
  {
    kind: "mdblist",
    name: "MDBList",
    detail:
      "Trakt, Letterboxd, Rotten Tomatoes audience, Metacritic users, Roger Ebert, MyAnimeList",
    url: "https://api.mdblist.com",
    keyUrl: "https://mdblist.com/preferences/",
  },
  { kind: "tmdb", name: "TMDB", detail: "Movies and series", url: "https://api.themoviedb.org" },
  {
    kind: "anilist",
    name: "AniList",
    detail: "Anime and manga",
    url: "https://graphql.anilist.co",
  },
  { kind: "musicbrainz", name: "MusicBrainz", detail: "Music", url: "https://musicbrainz.org" },
  {
    kind: "openlibrary",
    name: "Open Library",
    detail: "Books and comics",
    url: "https://openlibrary.org",
  },
];

export const metadataCacheSeconds = 86400;

export function metadataIntegrations(integrations: Integration[]) {
  return integrations.filter((integration) =>
    metadataProviders.some((provider) => provider.kind === integration.kind),
  );
}

export function metadataProviderNeedsSetup(provider: MetadataProvider) {
  return provider.kind === "musicbrainz" || Boolean(provider.keyUrl);
}

export function metadataProviderDraft(
  provider: MetadataProvider,
  integration?: Integration,
): MetadataProviderDraft {
  return {
    url: integration?.baseUrl ?? provider.url,
    secret: "",
    cacheHours: String((integration?.cacheTtlSeconds ?? metadataCacheSeconds) / 3600),
    contact: integration?.contact ?? "",
  };
}

function createMetadataProvider(
  api: Api,
  provider: MetadataProvider,
  base_url: string,
  options: object,
  secret = "",
) {
  return create_integration(api, {
    kind: provider.kind,
    name: provider.name,
    baseUrl: base_url,
    secret,
    options: {
      ...(provider.keyUrl ? {} : { cache_ttl_seconds: metadataCacheSeconds }),
      ...options,
    },
  });
}

export async function enableMetadataProvider(
  api: Api,
  provider: MetadataProvider,
  setup: { secret?: string; contact?: string } = {},
) {
  if (provider.keyUrl)
    await createMetadataProvider(api, provider, provider.url, {}, (setup.secret ?? "").trim());
  else if (provider.kind === "musicbrainz")
    await createMetadataProvider(api, provider, provider.url, { contact: setup.contact });
  else await createMetadataProvider(api, provider, provider.url, {});
}

export async function saveMetadataProvider(
  api: Api,
  provider: MetadataProvider,
  integration: Integration | undefined,
  draft: MetadataProviderDraft,
) {
  const base_url = integrationUrl(draft.url);
  const options = {
    ...(provider.keyUrl ? {} : { cache_ttl_seconds: Math.round(Number(draft.cacheHours) * 3600) }),
    ...(provider.kind === "musicbrainz" ? { contact: draft.contact } : {}),
  };
  if (integration) {
    await update_integration(
      api,
      { id: integration.id },
      {
        name: integration.name,
        baseUrl: base_url,
        ...(draft.secret ? { secret: draft.secret } : {}),
        options,
      },
    );
    return;
  }
  const { id } = await createMetadataProvider(api, provider, base_url, options, draft.secret);
  await set_integration_enabled(api, { id }, { enabled: false });
}
