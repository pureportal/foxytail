import type { ReactNode } from "react";
import type { Api } from "@foxytail/sdk";
import {
  recommendationCategory,
  turnQuestion,
  type RecommendationTurn,
  type RecommendedTitle,
} from "@foxytail/features";
import { Icon } from "../Icon";
import { AskPlaylist } from "./AskPlaylist";

export function AskTurn({
  api,
  turn,
  latest,
  busy,
  run,
  onAsk,
  onPlayTracks,
  renderPick,
}: {
  api: Api;
  turn: RecommendationTurn;
  latest: boolean;
  busy: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  onAsk: (question: string) => void;
  onPlayTracks: (items: string[], position: number) => void;
  renderPick: (pick: RecommendedTitle, integration: string | null) => ReactNode;
}) {
  const category = recommendationCategory(turn.kind);
  const answer = turn.answer;
  const question = turnQuestion(turn);
  return (
    <section
      className="ask-turn"
      data-latest={latest || undefined}
      data-thinking={turn.state === "loading" || undefined}
      aria-label={question}
    >
      <p className="ask-question">
        <Icon name={turn.spoken ? "microphone" : category.icon} />
        {question}
      </p>
      {turn.state === "loading" && (
        <div className="ask-thinking" role="status" aria-label="Thinking">
          {[0, 1, 2].map((index) => (
            <span key={index} />
          ))}
        </div>
      )}
      {turn.state === "failed" && (
        <p className="ask-error" role="alert">
          {turn.error}
        </p>
      )}
      {answer && (
        <>
          {answer.intro && <p className="ask-intro">{answer.intro}</p>}
          {turn.kind === "playlist" ? (
            <AskPlaylist
              api={api}
              name={question}
              answer={answer}
              run={run}
              onPlay={onPlayTracks}
            />
          ) : (
            <ul className="ask-picks" aria-label="Recommendations">
              {answer.picks.map((pick) => renderPick(pick, answer.integrationId ?? null))}
            </ul>
          )}
          {answer.sources.length > 0 && (
            <ul className="ask-sources" aria-label="Sources">
              {answer.sources.map((source) => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {latest && (
            <ul className="ask-followups" aria-label="Follow-ups">
              {category.refinements.map((refinement) => (
                <li key={refinement}>
                  <button type="button" disabled={busy} onClick={() => onAsk(refinement)}>
                    {refinement}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
