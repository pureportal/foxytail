import { useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import {
  askRecommendations,
  recommendationKinds,
  recommendationPoster,
  recommendationStarters,
  recommendationTarget,
  recommendationWatched,
  type RecommendationKind,
  type RecommendationTurn,
  type RecommendedTitle,
  type TitleTarget,
} from "@foxytail/features";
import { ArtworkImage } from "../ArtworkImage";
import { DiscoverDetails } from "../DiscoverDetails";
import { DiscoverImageView } from "../DiscoverPoster";
import { Icon } from "../Icon";
import { TabIndicator } from "../TabIndicator";
import { AskComposer } from "./AskComposer";
import "./ask.css";

function Pick({
  api,
  pick,
  requestable,
  requested,
  onOpen,
  onPlay,
  onRequest,
}: {
  api: Api;
  pick: RecommendedTitle;
  requestable: boolean;
  requested: boolean;
  onOpen: (target: TitleTarget) => void;
  onPlay: (pick: RecommendedTitle) => void;
  onRequest: (pick: RecommendedTitle) => void;
}) {
  const target = recommendationTarget(pick);
  const artwork = recommendationPoster(pick);
  const watched = recommendationWatched(pick);
  const available = pick.movie
    ? pick.movie.available_count > 0
    : pick.series
      ? pick.series.available_count > 0
      : false;
  return (
    <li className="ask-pick" data-owned={target ? true : undefined}>
      <button
        type="button"
        className="ask-pick-art"
        aria-label={target ? `Open ${pick.title}` : `Show ${pick.title}`}
        disabled={!target && !(requestable && pick.discover)}
        onClick={() => (target ? onOpen(target) : onRequest(pick))}
      >
        <Icon name={pick.kind === "movie" ? "movies" : "series"} />
        {artwork ? (
          <ArtworkImage api={api} artwork={artwork} />
        ) : (
          <DiscoverImageView api={api} file={pick.discover?.poster} size="w342" />
        )}
        {watched && (
          <span className="ask-pick-watched" title="Watched">
            <Icon name="check" />
          </span>
        )}
      </button>
      <div className="ask-pick-body">
        <h3>
          {pick.title}
          {pick.year ? <span> {pick.year}</span> : null}
        </h3>
        <p>{pick.reason}</p>
        <div className="ask-pick-actions">
          {target ? (
            <>
              <button
                type="button"
                className="primary button-with-icon"
                disabled={!available}
                onClick={() => onPlay(pick)}
              >
                <Icon name="play" filled />
                Play
              </button>
              <button type="button" onClick={() => onOpen(target)}>
                Details
              </button>
            </>
          ) : requested || pick.discover?.request ? (
            <span className="muted">Requested</span>
          ) : requestable && pick.discover ? (
            <button type="button" className="button-with-icon" onClick={() => onRequest(pick)}>
              <Icon name="plus" />
              Request
            </button>
          ) : (
            <span className="muted">Not in library</span>
          )}
        </div>
      </div>
    </li>
  );
}

function Turn({
  api,
  turn,
  requestable,
  requested,
  onOpen,
  onPlay,
  onRequest,
}: {
  api: Api;
  turn: RecommendationTurn;
  requestable: boolean;
  requested: ReadonlySet<string>;
  onOpen: (target: TitleTarget) => void;
  onPlay: (pick: RecommendedTitle) => void;
  onRequest: (pick: RecommendedTitle, integration: string) => void;
}) {
  return (
    <section className="ask-turn" aria-label={turn.question}>
      <p className="ask-question">{turn.question}</p>
      {turn.state === "loading" && (
        <div className="ask-thinking" role="status" aria-label="Thinking">
          {[0, 1, 2].map((index) => (
            <span key={index} />
          ))}
        </div>
      )}
      {turn.state === "failed" && <p role="alert">{turn.error}</p>}
      {turn.answer && (
        <>
          {turn.answer.intro && <p className="ask-intro">{turn.answer.intro}</p>}
          <ul className="ask-picks" aria-label="Recommendations">
            {turn.answer.picks.map((pick) => (
              <Pick
                key={`${pick.kind}:${pick.title}`}
                api={api}
                pick={pick}
                requestable={requestable && Boolean(turn.answer!.integration_id)}
                requested={Boolean(
                  pick.discover && requested.has(`${pick.discover.entity}:${pick.discover.id}`),
                )}
                onOpen={onOpen}
                onPlay={onPlay}
                onRequest={(pick) => onRequest(pick, turn.answer!.integration_id!)}
              />
            ))}
          </ul>
          {turn.answer.sources.length > 0 && (
            <ul className="ask-sources" aria-label="Sources">
              {turn.answer.sources.map((source) => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

export function AskAi({
  api,
  identity,
  run,
  initialQuestion,
  openTitle,
  playMovie,
  playSeries,
  openRequests,
  openSettings,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  initialQuestion: string;
  openTitle: (target: TitleTarget) => void;
  playMovie: (id: string) => Promise<void>;
  playSeries: (id: string) => Promise<void>;
  openRequests: () => void;
  openSettings: () => void;
}) {
  const [turns, setTurns] = useState<RecommendationTurn[]>([]);
  const [kind, setKind] = useState<RecommendationKind>("any");
  const [requesting, setRequesting] = useState<{
    pick: RecommendedTitle;
    integration: string;
  } | null>(null);
  const [requested, setRequested] = useState<ReadonlySet<string>>(new Set());
  const generation = useRef(0);
  const asked = useRef(false);
  const busy = turns.some((turn) => turn.state === "loading");
  const ask = (question: string) => {
    const current = generation.current;
    const earlier = turns;
    setTurns([...earlier, { question, kind, state: "loading" }]);
    void askRecommendations(
      api,
      question,
      kind,
      navigator.language || "en",
      earlier,
      () => current === generation.current,
    ).then((result) => {
      if (result)
        setTurns((existing) =>
          existing.map((turn, index) => (index === earlier.length ? result : turn)),
        );
    });
  };
  useEffect(() => {
    if (initialQuestion && !asked.current) {
      asked.current = true;
      ask(initialQuestion);
    }
  }, [initialQuestion]);
  const play = (pick: RecommendedTitle) =>
    void run(() =>
      pick.movie
        ? playMovie(pick.movie.id)
        : pick.series
          ? playSeries(pick.series.id)
          : Promise.resolve(),
    );
  return (
    <section className="ask-page" aria-label="Ask AI">
      <div className="page-heading">
        <h1>Ask AI</h1>
        {turns.length > 0 && (
          <div className="actions">
            <button
              type="button"
              className="button-with-icon"
              onClick={() => {
                generation.current++;
                setTurns([]);
              }}
            >
              <Icon name="refresh" />
              New conversation
            </button>
          </div>
        )}
      </div>
      <div className="ask-controls">
        <AskComposer
          label="What would you like to watch?"
          placeholder={
            turns.length
              ? "Refine, for example: shorter, funnier, newer"
              : "What would you like to watch?"
          }
          disabled={busy}
          onAsk={ask}
        />
        <nav className="view-tabs" aria-label="Recommend">
          <TabIndicator />
          {recommendationKinds.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-current={kind === value ? "page" : undefined}
              onClick={() => setKind(value)}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>
      {turns.length === 0 && (
        <ul className="ask-starters" aria-label="Suggestions">
          {recommendationStarters.map((starter) => (
            <li key={starter}>
              <button type="button" disabled={busy} onClick={() => ask(starter)}>
                {starter}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="ask-turns">
        {[...turns].reverse().map((turn, index) => (
          <Turn
            key={turns.length - index}
            api={api}
            turn={turn}
            requestable={!identity.child}
            requested={requested}
            onOpen={openTitle}
            onPlay={play}
            onRequest={(pick, integration) => setRequesting({ pick, integration })}
          />
        ))}
      </div>
      {requesting?.pick.discover && (
        <DiscoverDetails
          api={api}
          identity={identity}
          item={requesting.pick.discover}
          integration={requesting.integration}
          kind={requesting.pick.kind === "movie" ? "movie" : "series"}
          run={run}
          onClose={() => setRequesting(null)}
          onRequested={() =>
            setRequested(
              (current) =>
                new Set([
                  ...current,
                  `${requesting.pick.discover!.entity}:${requesting.pick.discover!.id}`,
                ]),
            )
          }
          openRequests={openRequests}
          openSettings={openSettings}
        />
      )}
    </section>
  );
}
