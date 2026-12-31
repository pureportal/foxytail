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
import { SelectRow } from "./SelectRow";
import { SwitchRow } from "./SwitchRow";
import "../player.css";
import "./playback.css";

const bufferAheadChoices = [15, 30, 60, 120];
const bufferBehindChoices = [0, 30, 60, 120];
const secondsOption = (seconds: number) => [seconds, `${seconds} seconds`] as const;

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
      <section className="setting-rows" aria-label="Playback">
        <SelectRow
          label="Maximum quality"
          value={preferences.maxQuality}
          options={maxQualityChoices.map(
            (height) => [height, height === 0 ? "Original" : `${height}p`] as const,
          )}
          onChange={(maxQuality) => onChange({ ...preferences, maxQuality })}
        />
        <SwitchRow
          label="Autoplay next episode"
          checked={preferences.autoplayNext}
          onChange={(autoplayNext) => onChange({ ...preferences, autoplayNext })}
        />
        <SwitchRow
          label="Skip intros and recaps"
          checked={preferences.skipIntros}
          onChange={(skipIntros) => onChange({ ...preferences, skipIntros })}
        />
        <SelectRow
          label="Buffer ahead"
          value={preferences.bufferAhead}
          options={bufferAheadChoices.map(secondsOption)}
          onChange={(bufferAhead) => onChange({ ...preferences, bufferAhead })}
        />
        <SelectRow
          label="Keep behind"
          value={preferences.bufferBehind}
          options={bufferBehindChoices.map(secondsOption)}
          onChange={(bufferBehind) => onChange({ ...preferences, bufferBehind })}
        />
        {bufferLimited && preferences.bufferBehind > 0 && (
          <div className="buffer-recommendation" role="status">
            <p>Playback keeps pausing to buffer because Keep behind uses this device's memory.</p>
            <button type="button" onClick={() => onChange({ ...preferences, bufferBehind: 0 })}>
              Set Keep behind to 0 seconds
            </button>
          </div>
        )}
      </section>
      <section className="settings-section">
        <h3>Subtitle style</h3>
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
    <div className="settings-list">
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
    </div>
  );
}
