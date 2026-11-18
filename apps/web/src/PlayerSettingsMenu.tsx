import type { FileTracks, PlaybackSession } from "@foxytail/contracts";
import {
  qualityOptions,
  skippableChapter,
  versionLabel,
  videoTrackLabel,
  type QualityOption,
  type SleepTimer,
} from "@foxytail/features";
import { useState } from "react";
import { Icon } from "./Icon";
import { SleepTimerField } from "./SleepTimerField";
import { PointerFollowSettings } from "./PointerFollowSettings";
import { isWindows } from "./native";
import { AmbientPlayerSetting } from "./settings/ambient/AmbientPlayerSetting";
import type { PointerFollow } from "./pointerFollow";
import {
  defaultPlayerPreferences,
  pictureAdjustmentRange,
  pictureAdjustments,
  pictureFilter,
  type PlayerPreferences,
} from "./playerPreferences";

const adjustmentNames = {
  brightness: "Brightness",
  contrast: "Contrast",
  saturation: "Saturation",
};

export const playbackRates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function PlayerSettingsMenu({
  files,
  source,
  session,
  ready,
  rate,
  quality,
  preferences,
  queued,
  sleepTimer,
  follow,
  onRate,
  onQuality,
  onVideo,
  onVersion,
  onPreferences,
  onFollow,
  onSaveFrame,
  onStats,
  onShortcuts,
  onError,
}: {
  files: FileTracks[];
  source: FileTracks;
  session: PlaybackSession;
  ready: boolean;
  rate: number;
  quality: QualityOption | null;
  preferences: PlayerPreferences;
  queued: boolean;
  sleepTimer?: SleepTimer;
  follow?: PointerFollow;
  onRate: (rate: number) => void;
  onQuality: (quality: QualityOption | null) => void;
  onVideo: (track: number) => void;
  onVersion: (file: string) => void;
  onPreferences: (preferences: PlayerPreferences) => void;
  onFollow: (follow: PointerFollow) => void;
  onSaveFrame: () => void;
  onStats: () => void;
  onShortcuts: () => void;
  onError: (error: unknown) => void;
}) {
  const videos = source.tracks.filter((track) => track.kind === "video");
  const current = videos.find((track) => track.index === session.plan.video_track) ?? videos[0];
  const qualities = qualityOptions(current);
  const [adjusting, setAdjusting] = useState(Boolean(pictureFilter(preferences)));
  return (
    <div className="player-settings-menu">
      <label>
        Speed
        <select
          aria-label="Speed"
          value={rate}
          disabled={!ready}
          onChange={(event) => onRate(Number(event.target.value))}
        >
          {playbackRates.map((value) => (
            <option key={value} value={value}>
              {value}×
            </option>
          ))}
        </select>
      </label>
      {qualities.length > 0 && (
        <label>
          Quality
          <select
            aria-label="Quality"
            value={
              qualities.some((option) => option.height === quality?.height) ? quality?.height : 0
            }
            disabled={!ready}
            onChange={(event) =>
              onQuality(
                qualities.find((option) => option.height === Number(event.target.value)) ?? null,
              )
            }
          >
            <option value={0}>Original</option>
            {qualities.map((option) => (
              <option key={option.height} value={option.height}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {videos.length > 1 && (
        <label>
          Video track
          <select
            aria-label="Video track"
            value={session.plan.video_track ?? ""}
            disabled={!ready}
            onChange={(event) => onVideo(Number(event.target.value))}
          >
            {videos.map((track, position) => {
              const label = videoTrackLabel(track, position);
              return (
                <option key={track.index} value={track.index}>
                  {[label.name, label.detail].filter(Boolean).join(" · ")}
                </option>
              );
            })}
          </select>
        </label>
      )}
      {files.length > 1 && (
        <label>
          Version
          <select
            aria-label="Version"
            value={source.file_id}
            disabled={!ready}
            onChange={(event) => onVersion(event.target.value)}
          >
            {files.map((file) => (
              <option key={file.file_id} value={file.file_id}>
                {versionLabel(file)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Picture
        <select
          aria-label="Picture"
          value={preferences.fit}
          onChange={(event) =>
            onPreferences({ ...preferences, fit: event.target.value as PlayerPreferences["fit"] })
          }
        >
          <option value="contain">Fit</option>
          <option value="cover">Fill</option>
          <option value="fill">Stretch</option>
        </select>
      </label>
      <button
        className="player-text-button player-style-toggle"
        aria-expanded={adjusting}
        onClick={() => setAdjusting(!adjusting)}
      >
        Adjust picture
        <Icon name={adjusting ? "chevronUp" : "chevronDown"} />
      </button>
      {adjusting && (
        <div className="player-adjustments">
          {pictureAdjustments.map((name) => (
            <label key={name}>
              <span>{adjustmentNames[name]}</span>
              <input
                type="range"
                {...pictureAdjustmentRange}
                value={preferences[name]}
                onChange={(event) =>
                  onPreferences({ ...preferences, [name]: Number(event.target.value) })
                }
              />
              <output>{preferences[name]}%</output>
            </label>
          ))}
          {pictureFilter(preferences) && (
            <button
              className="player-text-button"
              onClick={() =>
                onPreferences({
                  ...preferences,
                  brightness: defaultPlayerPreferences.brightness,
                  contrast: defaultPlayerPreferences.contrast,
                  saturation: defaultPlayerPreferences.saturation,
                })
              }
            >
              Reset picture
            </button>
          )}
        </div>
      )}
      {isWindows() && <AmbientPlayerSetting onError={onError} />}
      <label>
        Volume boost
        <select
          aria-label="Volume boost"
          value={preferences.volumeBoost}
          onChange={(event) =>
            onPreferences({ ...preferences, volumeBoost: Number(event.target.value) })
          }
        >
          <option value={100}>Off</option>
          <option value={150}>150%</option>
          <option value={200}>200%</option>
        </select>
      </label>
      <label className="player-toggle-row">
        Night mode
        <input
          type="checkbox"
          checked={preferences.nightMode}
          onChange={(event) => onPreferences({ ...preferences, nightMode: event.target.checked })}
        />
      </label>
      {queued && (
        <label className="player-toggle-row">
          Autoplay next
          <input
            type="checkbox"
            checked={preferences.autoplayNext}
            onChange={(event) =>
              onPreferences({ ...preferences, autoplayNext: event.target.checked })
            }
          />
        </label>
      )}
      {source.chapters.some(skippableChapter) && (
        <label className="player-toggle-row">
          Skip intros
          <input
            type="checkbox"
            checked={preferences.skipIntros}
            onChange={(event) =>
              onPreferences({ ...preferences, skipIntros: event.target.checked })
            }
          />
        </label>
      )}
      {follow && <PointerFollowSettings value={follow} onChange={onFollow} />}
      {sleepTimer && <SleepTimerField model={sleepTimer} />}
      {session.plan.delivery === "hls-fmp4" && (
        <>
          <label>
            Buffer ahead
            <select
              aria-label="Buffer ahead"
              value={preferences.bufferAhead}
              onChange={(event) =>
                onPreferences({ ...preferences, bufferAhead: Number(event.target.value) })
              }
            >
              {[15, 30, 60, 120].map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds} seconds
                </option>
              ))}
            </select>
          </label>
          <label>
            Keep behind
            <select
              aria-label="Keep behind"
              value={preferences.bufferBehind}
              onChange={(event) =>
                onPreferences({ ...preferences, bufferBehind: Number(event.target.value) })
              }
            >
              {[0, 30, 60, 120].map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds} seconds
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <div className="player-menu-actions">
        <button className="player-text-button" disabled={!ready} onClick={onSaveFrame}>
          Save frame
        </button>
        <button className="player-text-button" onClick={onStats}>
          Stream info
        </button>
        <button className="player-text-button" onClick={onShortcuts}>
          Keyboard shortcuts
        </button>
      </div>
    </div>
  );
}
