import { useState } from "react";
import type { Api } from "@foxytail/sdk";
import {
  recommendationCreator,
  recommendationTracks,
  saveRecommendationPlaylist,
  type RecommendationAnswer,
} from "@foxytail/features";
import { Icon } from "../Icon";
import { StableLabel } from "../StableLabel";
import { AskArtwork } from "./AskPick";

export function AskPlaylist({
  api,
  name,
  answer,
  run,
  onPlay,
}: {
  api: Api;
  name: string;
  answer: RecommendationAnswer;
  run: (work: () => Promise<void>) => Promise<void>;
  onPlay: (items: string[], position: number) => void;
}) {
  const [saved, setSaved] = useState(false);
  const tracks = recommendationTracks(answer);
  return (
    <div className="ask-playlist">
      <div className="ask-playlist-actions">
        <button
          type="button"
          className="primary button-with-icon"
          onClick={() => onPlay(tracks, 0)}
        >
          <Icon name="play" filled />
          Play all
        </button>
        <button
          type="button"
          className="button-with-icon"
          disabled={saved}
          onClick={() =>
            void run(async () => {
              await saveRecommendationPlaylist(api, name, tracks);
              setSaved(true);
            })
          }
        >
          <Icon name={saved ? "check" : "plus"} />
          <StableLabel
            value={saved ? "Saved" : "Save playlist"}
            options={["Save playlist", "Saved"]}
          />
        </button>
      </div>
      <ol className="ask-tracks" aria-label="Playlist">
        {answer.picks.map((pick, index) => (
          <li key={pick.track!.id}>
            <button
              type="button"
              className="ask-track"
              aria-label={`Play ${pick.title}`}
              onClick={() => onPlay(tracks, index)}
            >
              <span className="ask-track-number">{index + 1}</span>
              <span className="ask-track-art">
                <AskArtwork api={api} pick={pick} />
                <Icon name="play" filled />
              </span>
              <span className="ask-track-text">
                <strong>{pick.title}</strong>
                <span>{recommendationCreator(pick)}</span>
              </span>
              <span className="ask-track-reason">{pick.reason}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
