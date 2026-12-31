import { useEffect, useState } from "react";
import type { LocalPlayback } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { SubtitleAppearance } from "../SubtitleAppearance";
import { useDeviceSettings, useDeviceSettingsState } from "../deviceSettings";
import {
  captionStyle,
  maxQualityChoices,
  readPlayerPreferences,
  savePlayerPreferences,
} from "../playerPreferences";
import { PlaybackLanguagesSettings } from "./PlaybackLanguages";
import "../player.css";

const bufferAheadChoices = [15, 30, 60, 120];
const bufferBehindChoices = [0, 30, 60, 120];

export function PlaybackFields<Preferences extends LocalPlayback>({
  preferences,
  onChange,
  bufferLimited,
  systemSubtitles = false,
}: {
  preferences: Preferences;
  onChange: (preferences: Preferences) => void;
  bufferLimited: boolean;
  systemSubtitles?: boolean;
}) {
  return (
    <>
      <section className="settings-section">
        <h2>Playback</h2>
        <div className="playback-settings-fields">
          <label>
            Maximum quality
            <select
              value={preferences.maxQuality}
              onChange={(event) =>
                onChange({ ...preferences, maxQuality: Number(event.target.value) })
              }
            >
              {maxQualityChoices.map((height) => (
                <option key={height} value={height}>
                  {height === 0 ? "Original" : `${height}p`}
                </option>
              ))}
            </select>
          </label>
          <label>
            Buffer ahead
            <select
              value={preferences.bufferAhead}
              onChange={(event) =>
                onChange({ ...preferences, bufferAhead: Number(event.target.value) })
              }
            >
              {bufferAheadChoices.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds} seconds
                </option>
              ))}
            </select>
          </label>
          <label>
            Keep behind
            <select
              value={preferences.bufferBehind}
              onChange={(event) =>
                onChange({ ...preferences, bufferBehind: Number(event.target.value) })
              }
            >
              {bufferBehindChoices.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds} seconds
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="playback-settings-toggle">
          <input
            type="checkbox"
            checked={preferences.autoplayNext}
            onChange={(event) => onChange({ ...preferences, autoplayNext: event.target.checked })}
          />
          Autoplay next episode
        </label>
        <label className="playback-settings-toggle">
          <input
            type="checkbox"
            checked={preferences.skipIntros}
            onChange={(event) => onChange({ ...preferences, skipIntros: event.target.checked })}
          />
          Skip intros and recaps
        </label>
        {bufferLimited && (
          <div
            className={
              preferences.bufferBehind > 0
                ? "buffer-recommendation"
                : "buffer-recommendation invisible"
            }
            role="status"
          >
            <p>Playback keeps pausing to buffer because Keep behind uses this device's memory.</p>
            <button type="button" onClick={() => onChange({ ...preferences, bufferBehind: 0 })}>
              Set Keep behind to 0 seconds
            </button>
          </div>
        )}
      </section>
      <section className="settings-section">
        <h2>Subtitle style</h2>
        <div className="subtitle-preview" aria-hidden="true">
          <div
            className="player-captions"
            data-position={preferences.subtitlePosition}
            data-style={preferences.subtitleStyle}
            style={captionStyle(preferences)}
          >
            <span>The quick brown fox</span>
          </div>
        </div>
        <SubtitleAppearance
          preferences={preferences}
          onChange={onChange}
          systemStyle={systemSubtitles}
        />
      </section>
    </>
  );
}

export function PlaybackSettings({
  api,
  onError,
}: {
  api: Api;
  onError: (error: unknown) => void;
}) {
  const [preferences, setPreferences] = useState(readPlayerPreferences);
  const sync = useDeviceSettings();
  const state = useDeviceSettingsState(sync);
  useEffect(() => sync?.subscribe(() => setPreferences(readPlayerPreferences())), [sync]);
  return (
    <>
      <PlaybackFields
        preferences={preferences}
        bufferLimited={Boolean(state?.bufferLimited)}
        onChange={(next) => {
          setPreferences(next);
          try {
            savePlayerPreferences(next);
          } catch (error) {
            onError(error);
            return;
          }
          sync?.sync().catch(onError);
        }}
      />
      <PlaybackLanguagesSettings api={api} onError={onError} />
    </>
  );
}
