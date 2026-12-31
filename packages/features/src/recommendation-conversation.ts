import type { Api } from "@foxytail/sdk";
import { discoverKey } from "./discover-requested.ts";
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
  busy: boolean;
};

export class RecommendationConversation {
  private state: Snapshot = { kind: "any", turns: [], busy: false };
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
}

export function recommendationAction(
  pick: RecommendedTitle,
  requestable: boolean,
  requested: ReadonlySet<string>,
): RecommendationAction {
  if (pick.book) return "open";
  if (pick.movie || pick.series || pick.track) return "play";
  if (!pick.discover) return "unavailable";
  if (pick.discover.request || requested.has(discoverKey(pick.discover))) return "requested";
  return requestable ? "request" : "unavailable";
}
