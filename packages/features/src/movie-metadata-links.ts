import type { components } from "@foxytail/contracts";
import { patternMatches } from "./metadata-match.ts";

type Links = components["schemas"]["MovieMetadataLinks"];

export const tmdbIdPattern = "[1-9][0-9]{0,9}";
export const imdbIdPattern = "tt[0-9]{7,10}";

export function movieMetadataLinkUrls(links: Links) {
  return [
    ...(links.tmdbId
      ? [
          {
            label: "TMDB",
            url: `https://www.themoviedb.org/movie/${encodeURIComponent(links.tmdbId)}`,
          },
        ]
      : []),
    ...(links.imdbId
      ? [
          {
            label: "IMDb",
            url: `https://www.imdb.com/title/${encodeURIComponent(links.imdbId)}/`,
          },
        ]
      : []),
  ];
}

export function movieMetadataLinksInput(tmdb: string, imdb: string) {
  const tmdbId = tmdb.trim() || null;
  const imdbId = imdb.trim() || null;
  if (!tmdbId && !imdbId) throw new Error("Enter a TMDB or IMDb ID.");
  if (tmdbId && !patternMatches(tmdbIdPattern, tmdbId)) throw new Error("Check the TMDB ID.");
  if (imdbId && !patternMatches(imdbIdPattern, imdbId)) throw new Error("Check the IMDb ID.");
  return { tmdbId, imdbId };
}
