import { ApiError, recommendations_answer, recommendations_ask, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { message } from "./api-errors.ts";
import type { TitleTarget } from "./catalog.ts";

export type RecommendationKind = components["schemas"]["RecommendationKind"];
export type RecommendationAnswer = components["schemas"]["RecommendationAnswer"];
export type RecommendedTitle = components["schemas"]["RecommendedTitle"];

export type RecommendationTurn = {
  question: string;
  kind: RecommendationKind;
  state: "loading" | "done" | "failed";
  answer?: RecommendationAnswer;
  error?: string;
};

export const recommendationKinds: readonly (readonly [RecommendationKind, string])[] = [
  ["any", "Anything"],
  ["movie", "Movies"],
  ["series", "Series"],
];

export const recommendationStarters: readonly string[] = [
  "Something to watch tonight",
  "A feel-good movie",
  "Hidden gems in my library",
  "A series to binge this weekend",
  "Something like my favorites",
  "A mind-bending thriller",
];

const PREVIOUS_LIMIT = 4;

export function recommendationTarget(pick: RecommendedTitle): TitleTarget | null {
  if (pick.movie) return { type: "movie", id: pick.movie.id };
  if (pick.series) return { type: "series", id: pick.series.id };
  return null;
}

export function recommendationPoster(pick: RecommendedTitle) {
  return pick.movie?.artwork ?? pick.series?.artwork ?? null;
}

export function recommendationWatched(pick: RecommendedTitle) {
  if (pick.movie) return pick.movie.watched;
  if (pick.series)
    return pick.series.episode_count > 0 && pick.series.watched_count >= pick.series.episode_count;
  return false;
}

export function previousTurns(turns: readonly RecommendationTurn[]) {
  return turns
    .filter((turn) => turn.state === "done" && turn.answer)
    .slice(-PREVIOUS_LIMIT)
    .map((turn) => ({
      question: turn.question,
      titles: turn.answer!.picks.map((pick) => pick.title),
    }));
}

export async function askRecommendations(
  api: Api,
  question: string,
  kind: RecommendationKind,
  language: string,
  earlier: readonly RecommendationTurn[],
  current: () => boolean,
  wait: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 1000)),
): Promise<RecommendationTurn | null> {
  try {
    let response = await recommendations_ask(api, {
      question,
      kind,
      language,
      previous: previousTurns(earlier),
    });
    const started = Date.now();
    while (response.state === "running" && Date.now() - started < 600_000) {
      await wait();
      if (!current()) return null;
      response = await recommendations_answer(api, { id: response.id });
    }
    if (!current()) return null;
    return response.state === "done" && response.answer
      ? { question, kind, state: "done", answer: response.answer }
      : {
          question,
          kind,
          state: "failed",
          error: message(new ApiError(response.error ?? "recommendation_failed", 200)),
        };
  } catch (error) {
    return current() ? { question, kind, state: "failed", error: message(error) } : null;
  }
}
