import type { components } from "@foxytail/contracts";
import { patternMatches } from "./metadata-match.ts";

type Links = components["schemas"]["MovieMetadataLinks"];

export const tmdbIdPattern = "[1-9][0-9]{0,9}";
export const imdbIdPattern = "tt[0-9]{7,10}";

export function movieMetadataLinkUrls(links: Links) {
  return [
    ...(links.tmdb_id
      ? [
          {
            label: "TMDB",
            url: `https://www.themoviedb.org/movie/${encodeURIComponent(links.tmdb_id)}`,
          },
        ]
      : []),
    ...(links.imdb_id
      ? [
          {
            label: "IMDb",
            url: `https://www.imdb.com/title/${encodeURIComponent(links.imdb_id)}/`,
          },
        ]
      : []),
  ];
}

export function movieMetadataLinksInput(tmdb: string, imdb: string) {
  const tmdb_id = tmdb.trim() || null;
  const imdb_id = imdb.trim() || null;
  if (!tmdb_id && !imdb_id) throw new Error("Enter a TMDB or IMDb ID.");
  if (tmdb_id && !patternMatches(tmdbIdPattern, tmdb_id)) throw new Error("Check the TMDB ID.");
  if (imdb_id && !patternMatches(imdbIdPattern, imdb_id)) throw new Error("Check the IMDb ID.");
  return { tmdb_id, imdb_id };
}
