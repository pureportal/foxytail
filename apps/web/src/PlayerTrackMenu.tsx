import { useId, useRef, useState } from "react";
import type { FileTracks, PlaybackSession, SidecarSubtitle, Track } from "@foxytail/contracts";
import {
  audioTrackLabel,
  sidecarLabel,
  subtitleTrackLabel,
  type TrackLabel,
} from "@foxytail/features";
import { Icon } from "./Icon";
import { SubtitleAppearance } from "./SubtitleAppearance";
import type { PlayerPreferences } from "./playerPreferences";

export type SubtitleChoice = { track?: Track; sidecar?: SidecarSubtitle } | null;

function Choice({
  group,
  label,
  checked,
  disabled,
  unavailable,
  onSelect,
}: {
  group: string;
  label: TrackLabel;
  checked: boolean;
  disabled: boolean;
  unavailable?: boolean;
  onSelect: () => void;
}) {
  const detail = unavailable
    ? [label.detail, "Unavailable"].filter(Boolean).join(" · ")
    : label.detail;
  return (
    <label className="player-choice" data-selected={checked || undefined}>
      <input
        type="radio"
        name={group}
        checked={checked}
        disabled={disabled || unavailable}
        onChange={onSelect}
      />
      <span className="player-choice-mark">{checked && <Icon name="check" />}</span>
      <span className="player-choice-text">
        <strong>{label.name}</strong>
        {detail && <small>{detail}</small>}
      </span>
    </label>
  );
}

export function PlayerTrackMenu({
  source,
  session,
  ready,
  preferences,
  subtitleDelay,
  localSubtitle,
  onPreferences,
  onAudio,
  onSubtitle,
  onLoadSubtitle,
  onSubtitleDelay,
  onShowLines,
}: {
  source: FileTracks;
  session: PlaybackSession;
  ready: boolean;
  preferences: PlayerPreferences;
  subtitleDelay: number;
  localSubtitle: string | null;
  onPreferences: (preferences: PlayerPreferences) => void;
  onAudio: (track: Track) => void;
  onSubtitle: (choice: SubtitleChoice) => void;
  onLoadSubtitle: (file: File) => void;
  onSubtitleDelay: (milliseconds: number) => void;
  onShowLines: () => void;
}) {
  const group = useId();
  const [styling, setStyling] = useState(false);
  const subtitleFile = useRef<HTMLInputElement>(null);
  const audio = source.tracks.filter((track) => track.kind === "audio");
  const subtitles = source.tracks.filter((track) => track.kind === "subtitle");
  const plan = session.plan;
  const captionsOn = !localSubtitle && (plan.subtitleTrack != null || Boolean(plan.subtitleFileId));
  const canShift = (captionsOn || Boolean(localSubtitle)) && !plan.subtitleBurnIn;
  const shiftable =
    canShift || [...subtitles, ...source.sidecars].some((track) => track.selectable);
  return (
    <div className="player-track-menu">
      {audio.length > 1 && (
        <fieldset>
          <legend>Audio</legend>
          {audio.map((track, position) => (
            <Choice
              key={track.index}
              group={`${group}-audio`}
              label={audioTrackLabel(track, position)}
              checked={plan.audioTrack === track.index}
              disabled={!ready}
              onSelect={() => onAudio(track)}
            />
          ))}
        </fieldset>
      )}
      <fieldset>
        <legend>Subtitles</legend>
        <Choice
          group={`${group}-subtitles`}
          label={{ name: "Off", detail: "" }}
          checked={!captionsOn && !localSubtitle}
          disabled={!ready}
          onSelect={() => onSubtitle(null)}
        />
        {subtitles.map((track, position) => (
          <Choice
            key={track.index}
            group={`${group}-subtitles`}
            label={subtitleTrackLabel(track, position)}
            checked={captionsOn && plan.subtitleTrack === track.index}
            disabled={!ready}
            unavailable={!track.selectable}
            onSelect={() => onSubtitle({ track })}
          />
        ))}
        {source.sidecars.map((track) => (
          <Choice
            key={track.id}
            group={`${group}-subtitles`}
            label={sidecarLabel(track)}
            checked={captionsOn && plan.subtitleFileId === track.id}
            disabled={!ready}
            unavailable={!track.selectable}
            onSelect={() => onSubtitle({ sidecar: track })}
          />
        ))}
        {localSubtitle && (
          <Choice
            group={`${group}-subtitles`}
            label={{ name: localSubtitle, detail: "" }}
            checked
            disabled={!ready}
            onSelect={() => undefined}
          />
        )}
        <input
          ref={subtitleFile}
          type="file"
          accept=".srt,.vtt,.ass,.ssa"
          aria-label="Subtitle file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onLoadSubtitle(file);
          }}
        />
        <button
          className="player-text-button player-style-toggle"
          disabled={!ready}
          onClick={() => subtitleFile.current?.click()}
        >
          <Icon name="plus" />
          Load subtitle file
        </button>
        <button
          className="player-text-button player-style-toggle"
          aria-expanded={styling}
          onClick={() => setStyling(!styling)}
        >
          Subtitle style
          <Icon name={styling ? "chevronUp" : "chevronDown"} />
        </button>
        {styling && <SubtitleAppearance preferences={preferences} onChange={onPreferences} />}
        {shiftable && (
          <div className={canShift ? "player-timing" : "player-timing invisible"}>
            <button className="player-text-button player-style-toggle" onClick={onShowLines}>
              Subtitle lines
            </button>
            <div className="player-delay" role="group" aria-label="Subtitle delay">
              <span>Delay</span>
              <button
                className={
                  subtitleDelay === 0 ? "player-text-button invisible" : "player-text-button"
                }
                onClick={() => onSubtitleDelay(0)}
              >
                Reset
              </button>
              <button
                className="player-icon-button"
                aria-label="Show subtitles earlier"
                onClick={() => onSubtitleDelay(subtitleDelay - 100)}
              >
                −
              </button>
              <output aria-label={canShift ? "Subtitle delay value" : undefined}>
                {subtitleDelay > 0 ? "+" : ""}
                {(subtitleDelay / 1000).toFixed(1)} s
              </output>
              <button
                className="player-icon-button"
                aria-label="Show subtitles later"
                onClick={() => onSubtitleDelay(subtitleDelay + 100)}
              >
                +
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </div>
  );
}
