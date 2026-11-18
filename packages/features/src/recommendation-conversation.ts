import type { Api } from "@foxytail/sdk";
import {
  askRecommendations,
  type RecommendationKind,
  type RecommendationTurn,
  type RecommendedTitle,
} from "./recommendations.ts";

export type RecommendationAction = "play" | "open" | "request" | "requested" | "unavailable";

export const recommendationActionLabels: Record<RecommendationAction, string> = {
  play: "Play",
  open: "Open",
  request: "Request",
  requested: "Requested",
  unavailable: "Not in library",
};

type Snapshot = {
  kind: RecommendationKind;
  turns: readonly RecommendationTurn[];
  requested: ReadonlySet<string>;
  busy: boolean;
};

function discoverKey(pick: RecommendedTitle) {
  return pick.discover ? `${pick.discover.entity}:${pick.discover.id}` : null;
}

export class RecommendationConversation {
  private state: Snapshot = { kind: "any", turns: [], requested: new Set(), busy: false };
  private listeners = new Set<() => void>();
  private generation = 0;
  private api: Api;
  private language: string;

  constructor(api: Api, language: string) {
    this.api = api;
    this.language = language;
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(patch: Partial<Snapshot>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  choose(kind: RecommendationKind) {
    this.publish({ kind });
  }

  ask(question: string, kind = this.state.kind, spoken = false) {
    const text = question.trim();
    if (!text || this.state.busy) return;
    const generation = this.generation;
    const earlier = this.state.turns;
    this.publish({
      turns: [...earlier, { question: text, spoken, kind, state: "loading" }],
      busy: true,
    });
    void askRecommendations(
      this.api,
      text,
      spoken,
      kind,
      this.language,
      earlier,
      () => generation === this.generation,
    ).then((result) => {
      if (!result) return;
      this.publish({
        turns: this.state.turns.map((turn, index) => (index === earlier.length ? result : turn)),
        busy: false,
      });
    });
  }

  reset() {
    this.generation++;
    this.publish({ turns: [], busy: false });
  }

  markRequested(pick: RecommendedTitle) {
    const key = discoverKey(pick);
    if (key) this.publish({ requested: new Set([...this.state.requested, key]) });
  }

  action(pick: RecommendedTitle, requestable: boolean): RecommendationAction {
    if (pick.book) return "open";
    if (pick.movie || pick.series || pick.track) return "play";
    const key = discoverKey(pick);
    if (pick.discover?.request || (key && this.state.requested.has(key))) return "requested";
    if (requestable && pick.discover) return "request";
    return "unavailable";
  }
}
