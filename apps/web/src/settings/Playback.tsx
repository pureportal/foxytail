import { useEffect, useState } from "react";
import { languageOptions, languageTag, type LocalPlayback } from "@foxytail/features";
import { SubtitleAppearance } from "../SubtitleAppearance";
import { useDeviceSettings, useDeviceSettingsState } from "../deviceSettings";
import {
  captionStyle,
  languageCategories,
  maxQualityChoices,
  readPlayerPreferences,
  savePlayerPreferences,
  type LanguageCategory,
  type LanguagePreference,
} from "../playerPreferences";

const forcedOnly = "forced";
const off = "off";

const categoryNames: Record<LanguageCategory, string> = {
  movies: "Movies",
  series: "Series",
  anime: "Anime",
};

function LanguageFields({
  category,
  languages,
  onChange,
}: {
  category: LanguageCategory;
  languages: LanguagePreference;
  onChange: (languages: LanguagePreference) => void;
}) {
  const audio = languageTag(languages.audioLanguage);
  const subtitles = languageTag(languages.subtitleLanguage);
  return (
    <fieldset className="playback-languages">
      <legend>{categoryNames[category]}</legend>
      <label>
        Audio
        <select
          value={audio}
          onChange={(event) => onChange({ ...languages, audioLanguage: event.target.value })}
        >
          <option value="">File default</option>
          {languageOptions(audio).map(({ tag, name }) => (
            <option key={tag} value={tag}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Subtitles
        <select
          value={subtitles || (languages.forcedSubtitles ? forcedOnly : off)}
          onChange={(event) => {
            const value = event.target.value;
            onChange({
              ...languages,
              subtitleLanguage: value === forcedOnly || value === off ? "" : value,
              forcedSubtitles: value !== off,
            });
          }}
        >
          <option value={off}>Off</option>
          <option value={forcedOnly}>Forced only</option>
          {languageOptions(subtitles).map(({ tag, name }) => (
            <option key={tag} value={tag}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  );
}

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
          {languageCategories.map((category) => (
            <LanguageFields
              key={category}
              category={category}
              languages={preferences.languages[category]}
              onChange={(languages) =>
                onChange({
                  ...preferences,
                  languages: { ...preferences.languages, [category]: languages },
                })
              }
            />
          ))}
        </div>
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
        {bufferLimited && preferences.bufferBehind > 0 && (
          <div className="buffer-recommendation" role="status">
            <p>Playback keeps pausing to buffer because Keep behind uses this device's memory.</p>
            <button type="button" onClick={() => onChange({ ...preferences, bufferBehind: 0 })}>
              Set Keep behind to 0 seconds
            </button>
          </div>
        )}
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

export function PlaybackSettings({ onError }: { onError: (error: unknown) => void }) {
  const [preferences, setPreferences] = useState(readPlayerPreferences);
  const sync = useDeviceSettings();
  const state = useDeviceSettingsState(sync);
  useEffect(() => sync?.subscribe(() => setPreferences(readPlayerPreferences())), [sync]);
  return (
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
  );
}
