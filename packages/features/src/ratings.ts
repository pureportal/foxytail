import type { components } from "@foxytail/contracts";

export type TitleRating = components["schemas"]["TitleRating"];
export type RatingGroup = "median" | "critics" | "audience";

export const ratingSourceLabels: Record<string, string> = {
  tmdb: "TMDB",
  imdb: "IMDb",
  rotten_tomatoes: "Rotten Tomatoes",
  rotten_tomatoes_audience: "RT Audience",
  metacritic: "Metacritic",
  metacritic_users: "Metacritic Users",
  trakt: "Trakt",
  letterboxd: "Letterboxd",
  rogerebert: "Roger Ebert",
  myanimelist: "MyAnimeList",
};

export const ratingGroupLabels: Record<RatingGroup, string> = {
  median: "Median",
  critics: "Critics",
  audience: "Audience",
};

const criticSources = new Set(["rotten_tomatoes", "metacritic", "rogerebert"]);

export function ratingSourceLabel(source: string) {
  return ratingSourceLabels[source] ?? source;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function combinedRating(ratings: readonly TitleRating[], group: RatingGroup) {
  return median(
    ratings
      .filter(
        (rating) =>
          rating.scale > 0 &&
          (group === "median" || criticSources.has(rating.source) === (group === "critics")),
      )
      .map((rating) => (rating.value * 10) / rating.scale),
  );
}

export function ratingText(rating: TitleRating) {
  if (rating.scale === 100)
    return rating.source.startsWith("rotten_tomatoes")
      ? `${Math.round(rating.value)}%`
      : String(Math.round(rating.value));
  if (rating.scale === 10) return rating.value.toFixed(1);
  return `${Number(rating.value.toFixed(1))}/${rating.scale}`;
}

export function ratingBadge(ratings: readonly TitleRating[], choice: string) {
  if (choice === "median" || choice === "critics" || choice === "audience") {
    const score = combinedRating(ratings, choice);
    return score === null ? null : score.toFixed(1);
  }
  const rating = ratings.find((entry) => entry.source === choice);
  return rating ? ratingText(rating) : null;
}
