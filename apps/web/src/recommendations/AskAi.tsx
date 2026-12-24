import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import {
  RecommendationConversation,
  recommendationCategories,
  recommendationCategory,
  recommendationTarget,
  type RecommendedTitle,
  type TitleTarget,
} from "@foxytail/features";
import { DiscoverDetails } from "../DiscoverDetails";
import { Icon } from "../Icon";
import { AskComposer } from "./AskComposer";
import { AskPick } from "./AskPick";
import { AskTurn } from "./AskTurn";
import "./ask.css";

export function AskAi({
  api,
  identity,
  run,
  initialQuestion,
  initialSpoken,
  voice,
  openTitle,
  playMovie,
  playSeries,
  playMusic,
  openRequests,
  openSettings,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  initialQuestion: string;
  initialSpoken: boolean;
  voice: boolean;
  openTitle: (target: TitleTarget) => void;
  playMovie: (id: string) => Promise<void>;
  playSeries: (id: string) => Promise<void>;
  playMusic: (items: string[], position: number) => Promise<void>;
  openRequests: () => void;
  openSettings: () => void;
}) {
  const conversation = useMemo(
    () => new RecommendationConversation(api, navigator.language || "en"),
    [api],
  );
  const { kind, turns, busy } = useSyncExternalStore(
    conversation.subscribe,
    conversation.getSnapshot,
  );
  const [requesting, setRequesting] = useState<{
    pick: RecommendedTitle;
    integration: string;
  } | null>(null);
  const category = recommendationCategory(kind);
  useEffect(() => {
    if (initialQuestion && !conversation.getSnapshot().turns.length)
      conversation.ask(initialQuestion, undefined, initialSpoken);
  }, [conversation, initialQuestion, initialSpoken]);
  const play = (pick: RecommendedTitle) =>
    void run(() =>
      pick.movie
        ? playMovie(pick.movie.id)
        : pick.series
          ? playSeries(pick.series.id)
          : playMusic([pick.track!.id], 0),
    );
  const renderPick = (pick: RecommendedTitle, integration: string | null) => {
    const action = conversation.action(pick, !identity.child && Boolean(integration));
    const target = recommendationTarget(pick);
    const request = () => setRequesting({ pick, integration: integration! });
    return (
      <AskPick
        key={`${pick.kind}:${pick.title}:${pick.creator ?? ""}`}
        api={api}
        pick={pick}
        action={action}
        onAction={() =>
          action === "play" ? play(pick) : action === "open" ? openTitle(target!) : request()
        }
        onOpen={target ? () => openTitle(target) : action === "request" ? request : null}
      />
    );
  };
  return (
    <section className="ask-page" data-empty={turns.length === 0 || undefined} aria-label="Ask AI">
      <div className="page-heading">
        <h1>Ask AI</h1>
        {turns.length > 0 && (
          <div className="actions">
            <button type="button" className="button-with-icon" onClick={() => conversation.reset()}>
              <Icon name="refresh" />
              New conversation
            </button>
          </div>
        )}
      </div>
      <div className="ask-controls">
        <AskComposer
          api={api}
          label={category.prompt}
          placeholder={turns.length ? "Ask a follow-up" : category.prompt}
          disabled={busy}
          voice={voice}
          onAsk={(question, spoken) => conversation.ask(question, kind, spoken)}
        />
        <div className="ask-categories" role="group" aria-label="Recommend">
          {recommendationCategories.map((option) => (
            <button
              key={option.kind}
              type="button"
              aria-pressed={kind === option.kind}
              onClick={() => conversation.choose(option.kind)}
            >
              <Icon name={option.icon} />
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {turns.length === 0 && (
        <ul className="ask-starters" aria-label="Suggestions">
          {category.starters.map((starter) => (
            <li key={`${kind}:${starter}`}>
              <button type="button" disabled={busy} onClick={() => conversation.ask(starter)}>
                <span className="ask-starter-icon">
                  <Icon name={category.icon} />
                </span>
                {starter}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="ask-turns">
        {[...turns].reverse().map((turn, index) => (
          <AskTurn
            key={turns.length - index}
            api={api}
            turn={turn}
            latest={index === 0}
            busy={busy}
            run={run}
            onAsk={(question) => conversation.ask(question, turn.kind)}
            onPlayTracks={(items, position) => void run(() => playMusic(items, position))}
            renderPick={renderPick}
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
          onRequested={() => conversation.markRequested(requesting.pick)}
          openRequests={openRequests}
          openSettings={openSettings}
        />
      )}
    </section>
  );
}
