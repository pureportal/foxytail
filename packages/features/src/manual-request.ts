import type { RequestScope } from "@foxytail/contracts";
import { ApiError, requests_create, type Api } from "@foxytail/sdk";
import { message } from "./api-errors.ts";
import { isBookKind } from "./books.ts";

export type ManualRequestKind =
  | "movie"
  | "series"
  | "anime"
  | "music"
  | "book"
  | "children"
  | "comic"
  | "manga";
export type ManualEpisodeNumbering = "season" | "absolute";
export type ManualRequestExtent = "episode" | "season";

interface Snapshot {
  title: string;
  kind: ManualRequestKind;
  numbering: ManualEpisodeNumbering;
  extent: ManualRequestExtent;
  season: string;
  episode: string;
  episodes: string;
  episodeNumbers: number[];
  languages: string[];
  busy: boolean;
  error: string | null;
  scopeError: string | null;
  scope: RequestScope | null;
  canSubmit: boolean;
}

const initial: Snapshot = {
  title: "",
  kind: "movie",
  numbering: "absolute",
  extent: "episode",
  season: "",
  episode: "",
  episodes: "",
  episodeNumbers: [],
  languages: [],
  busy: false,
  error: null,
  scopeError: null,
  scope: { type: "title" },
  canSubmit: false,
};

function ordinal(value: string, minimum: number, maximum: number): number | null {
  const text = value.trim();
  if (!/^[0-9]+$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) && number >= minimum && number <= maximum ? number : null;
}

function episodeNumbers(value: string): number[] | null {
  if (!value.trim() || value.length > 60000) return null;
  const numbers = new Set<number>();
  for (const part of value.split(",")) {
    const range = /^\s*([0-9]{1,5})(?:\s*-\s*([0-9]{1,5}))?\s*$/.exec(part);
    if (!range) return null;
    const first = Number(range[1]);
    const last = Number(range[2] ?? range[1]);
    if (first < 1 || last > 10000 || last < first) return null;
    for (let number = first; number <= last; number++) {
      if (numbers.has(number)) return null;
      numbers.add(number);
    }
  }
  return [...numbers].sort((first, second) => first - second);
}

function scope(state: Snapshot): Pick<Snapshot, "scope" | "scopeError" | "episodeNumbers"> {
  if (state.kind !== "series" && state.kind !== "anime")
    return { scope: { type: "title" }, scopeError: null, episodeNumbers: [] };
  const episode = ordinal(state.episode, 1, 10000);
  const absolute = state.kind === "anime" && state.numbering === "absolute";
  const season = absolute ? 0 : ordinal(state.season, 0, 1000);
  if (!absolute && state.extent === "season") {
    const numbers = episodeNumbers(state.episodes);
    return {
      scope: season != null && numbers ? { type: "season", season } : null,
      episodeNumbers: numbers ?? [],
      scopeError:
        season == null && state.season.trim()
          ? "Enter a season from 0 to 1,000."
          : !numbers && state.episodes.trim()
            ? "Enter unique episode numbers or ranges from 1 to 10,000, such as 1-12, 14."
            : null,
    };
  }
  const scopeError =
    !absolute && season == null && state.season.trim()
      ? "Enter a season from 0 to 1,000."
      : episode == null && state.episode.trim()
        ? "Enter an episode from 1 to 10,000."
        : null;
  if (episode == null || season == null) return { scope: null, scopeError, episodeNumbers: [] };
  return {
    scope: absolute ? { type: "absolute_episode", episode } : { type: "episode", season, episode },
    scopeError,
    episodeNumbers: [],
  };
}

export class ManualRequestDraft {
  private parent: Api;
  private active: Api | null = null;
  private generation = 0;
  private state: Snapshot = initial;
  private listeners = new Set<() => void>();

  constructor(api: Api) {
    this.parent = api;
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(change: Partial<Snapshot>) {
    const state = { ...this.state, ...change };
    Object.assign(state, scope(state));
    state.canSubmit =
      !!state.title.trim() &&
      state.scope != null &&
      (!isBookKind(state.kind) || state.languages.length > 0) &&
      !state.busy;
    this.state = state;
    for (const listener of this.listeners) listener();
  }
  setTitle(title: string) {
    if (!this.state.busy) this.publish({ title, error: null });
  }
  setKind(kind: ManualRequestKind) {
    if (!this.state.busy) this.publish({ kind, error: null });
  }
  setNumbering(numbering: ManualEpisodeNumbering) {
    if (!this.state.busy) this.publish({ numbering, error: null });
  }
  setExtent(extent: ManualRequestExtent) {
    if (!this.state.busy) this.publish({ extent, error: null });
  }
  setSeason(season: string) {
    if (!this.state.busy) this.publish({ season, error: null });
  }
  setEpisode(episode: string) {
    if (!this.state.busy) this.publish({ episode, error: null });
  }
  setEpisodes(episodes: string) {
    if (!this.state.busy) this.publish({ episodes, error: null });
  }
  setLanguages(languages: string[]) {
    if (!this.state.busy) this.publish({ languages, error: null });
  }
  dismissError() {
    this.publish({ error: null });
  }

  clear() {
    this.generation++;
    this.active?.forgetSession();
    this.active = null;
    this.state = initial;
    for (const listener of this.listeners) listener();
  }

  async submit(): Promise<boolean> {
    if (!this.state.canSubmit || !this.state.scope) return false;
    const generation = this.generation;
    const api = this.parent.sessionClient();
    this.active = api;
    const input = {
      title: this.state.title.trim(),
      kind: this.state.kind,
      scope: this.state.scope,
      ...(this.state.scope.type === "season" ? { episode_numbers: this.state.episodeNumbers } : {}),
      ...(isBookKind(this.state.kind) ? { languages: this.state.languages } : {}),
    };
    this.publish({ busy: true, error: null });
    try {
      await requests_create(api, input);
      if (generation !== this.generation) return false;
      this.publish({ title: "" });
      return true;
    } catch (error) {
      if (generation !== this.generation) return false;
      if (error instanceof ApiError && ["session_changed", "sign_in_required"].includes(error.code))
        throw error;
      this.publish({ error: message(error) });
      return false;
    } finally {
      api.forgetSession();
      if (this.active === api) this.active = null;
      if (generation === this.generation) this.publish({ busy: false });
    }
  }
}
