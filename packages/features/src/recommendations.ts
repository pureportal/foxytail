import {
  ApiError,
  music_create_playlist,
  recommendations_answer,
  recommendations_ask,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { message } from "./api-errors.ts";
import type { TitleTarget } from "./catalog.ts";

export type RecommendationKind = components["schemas"]["RecommendationKind"];
export type RecommendationAnswer = components["schemas"]["RecommendationAnswer"];
export type RecommendedTitle = components["schemas"]["RecommendedTitle"];

export type RecommendationTurn = {
  question: string;
  spoken: boolean;
  kind: RecommendationKind;
  state: "loading" | "done" | "failed";
  answer?: RecommendationAnswer;
  error?: string;
};

export type RecommendationIcon = "sparkles" | "movies" | "series" | "book" | "music";

export type RecommendationCategory = {
  kind: RecommendationKind;
  label: string;
  icon: RecommendationIcon;
  prompt: string;
  starters: readonly string[];
  refinements: readonly string[];
};

const watchRefinements = [
  "Shorter",
  "Funnier",
  "Newer",
  "Only from my library",
  "Something different",
];
const listenRefinements = ["More upbeat", "Calmer", "Newer", "Something different"];

export const recommendationCategories: readonly RecommendationCategory[] = [
  {
    kind: "any",
    label: "Anything",
    icon: "sparkles",
    prompt: "What are you in the mood for?",
    starters: [
      "Something to watch tonight",
      "Hidden gems in my library",
      "Something like my favorites",
      "A cozy evening on the couch",
      "Surprise me with something new",
      "Something for the whole family",
    ],
    refinements: watchRefinements,
  },
  {
    kind: "movie",
    label: "Movies",
    icon: "movies",
    prompt: "What would you like to watch?",
    starters: [
      "A feel-good movie",
      "A mind-bending thriller",
      "A movie for game night with friends",
      "A classic I haven't seen yet",
      "Something under 90 minutes",
      "Hidden gems in my library",
    ],
    refinements: watchRefinements,
  },
  {
    kind: "anime_movie",
    label: "Anime movies",
    icon: "movies",
    prompt: "What would you like to watch?",
    starters: [
      "A heartwarming anime film",
      "A visually stunning anime movie",
      "An epic anime adventure",
      "Anime films for beginners",
      "Something that will make me cry",
      "Hidden gems in my library",
    ],
    refinements: watchRefinements,
  },
  {
    kind: "series",
    label: "TV series",
    icon: "series",
    prompt: "What would you like to watch?",
    starters: [
      "A series to binge this weekend",
      "A short miniseries",
      "A gripping crime drama",
      "A comedy to unwind",
      "Sci-fi with a great story",
      "Something like my favorites",
    ],
    refinements: watchRefinements,
  },
  {
    kind: "anime_series",
    label: "Anime series",
    icon: "series",
    prompt: "What would you like to watch?",
    starters: [
      "An anime to binge this weekend",
      "A short anime with a complete story",
      "A big shōnen adventure",
      "A relaxing slice-of-life anime",
      "Anime for beginners",
      "Something like my favorites",
    ],
    refinements: watchRefinements,
  },
  {
    kind: "book",
    label: "Books",
    icon: "book",
    prompt: "What would you like to read?",
    starters: [
      "A page-turner for the weekend",
      "A manga to start",
      "A cozy book for a rainy day",
      "A short read",
      "A comic with great art",
      "Something like my favorites",
    ],
    refinements: ["Shorter", "Lighter", "Newer", "Only from my library", "Something different"],
  },
  {
    kind: "song",
    label: "Songs",
    icon: "music",
    prompt: "What would you like to listen to?",
    starters: [
      "Songs to focus",
      "Something upbeat",
      "Calm songs for the evening",
      "Throwback hits",
      "Songs for a road trip",
      "Songs like my favorites",
    ],
    refinements: listenRefinements,
  },
  {
    kind: "playlist",
    label: "Playlists",
    icon: "music",
    prompt: "What is the playlist for?",
    starters: [
      "Workout mix",
      "Chill evening",
      "Road trip",
      "Focus and study",
      "Dinner party",
      "Rainy day",
    ],
    refinements: [...listenRefinements, "Longer"],
  },
];

export function recommendationCategory(kind: RecommendationKind) {
  return recommendationCategories.find((category) => category.kind === kind)!;
}

const PREVIOUS_LIMIT = 4;
const PLAYLIST_NAME_LIMIT = 120;

export function recommendationTarget(pick: RecommendedTitle): TitleTarget | null {
  if (pick.movie) return { type: "movie", id: pick.movie.id };
  if (pick.series) return { type: "series", id: pick.series.id };
  if (pick.book) return { type: "book", id: pick.book.id };
  if (pick.track?.release_id) return { type: "release", id: pick.track.release_id };
  return null;
}

export function recommendationPoster(pick: RecommendedTitle) {
  return (
    pick.movie?.artwork ?? pick.series?.artwork ?? pick.book?.artwork ?? pick.track?.artwork ?? null
  );
}

export function recommendationWatched(pick: RecommendedTitle) {
  if (pick.movie) return pick.movie.watched;
  if (pick.series)
    return pick.series.episode_count > 0 && pick.series.watched_count >= pick.series.episode_count;
  if (pick.book) return Boolean(pick.book.progress?.finished);
  return false;
}

export function recommendationPlayable(pick: RecommendedTitle) {
  if (pick.movie) return pick.movie.available_count > 0;
  if (pick.series) return pick.series.available_count > 0;
  return Boolean(pick.track);
}

export function recommendationCreator(pick: RecommendedTitle) {
  if (pick.track?.artists.length) return pick.track.artists.join(", ");
  if (pick.book?.authors.length) return pick.book.authors.join(", ");
  return pick.creator;
}

export function recommendationTracks(answer: RecommendationAnswer) {
  return answer.picks.flatMap((pick) => (pick.track ? [pick.track.id] : []));
}

export async function saveRecommendationPlaylist(api: Api, name: string, items: string[]) {
  return music_create_playlist(api, {
    name: name.trim().slice(0, PLAYLIST_NAME_LIMIT),
    definition: { kind: "manual", items },
  });
}

export function turnQuestion(turn: RecommendationTurn) {
  return turn.answer?.understood ?? turn.question;
}

export function previousTurns(turns: readonly RecommendationTurn[]) {
  return turns
    .filter((turn) => turn.state === "done" && turn.answer)
    .slice(-PREVIOUS_LIMIT)
    .map((turn) => ({
      question: turnQuestion(turn),
      titles: turn.answer!.picks.map((pick) => pick.title),
    }));
}

export async function askRecommendations(
  api: Api,
  question: string,
  spoken: boolean,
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
      spoken,
    });
    const started = Date.now();
    while (response.state === "running" && Date.now() - started < 600_000) {
      await wait();
      if (!current()) return null;
      response = await recommendations_answer(api, { id: response.id });
    }
    if (!current()) return null;
    return response.state === "done" && response.answer
      ? { question, spoken, kind, state: "done", answer: response.answer }
      : {
          question,
          spoken,
          kind,
          state: "failed",
          error: message(new ApiError(response.error ?? "recommendation_failed", 200)),
        };
  } catch (error) {
    return current() ? { question, spoken, kind, state: "failed", error: message(error) } : null;
  }
}
