import { useState } from "react";
import { languageOptions, languageTag } from "@foxytail/features";
import { SubtitleAppearance } from "../SubtitleAppearance";
import {
  captionStyle,
  maxQualityChoices,
  readPlayerPreferences,
  savePlayerPreferences,
  type PlayerPreferences,
} from "../playerPreferences";

const forcedOnly = "forced";
const off = "off";

export function PlaybackSettings({ onError }: { onError: (error: unknown) => void }) {
  const [preferences, setPreferences] = useState(readPlayerPreferences);
  const change = (next: PlayerPreferences) => {
    setPreferences(next);
    try {
      savePlayerPreferences(next);
    } catch (error) {
      onError(error);
    }
  };
  const audio = languageTag(preferences.audioLanguage);
  const subtitles = languageTag(preferences.subtitleLanguage);
  return (
    <>
      <section className="settings-section">
        <h2>Playback on this device</h2>
        <div className="playback-settings-fields">
          <label>
            Audio language
            <select
              value={audio}
              onChange={(event) => change({ ...preferences, audioLanguage: event.target.value })}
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
              value={subtitles || (preferences.forcedSubtitles ? forcedOnly : off)}
              onChange={(event) => {
                const value = event.target.value;
                change({
                  ...preferences,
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
          <label>
            Maximum quality
            <select
              value={preferences.maxQuality}
              onChange={(event) =>
                change({ ...preferences, maxQuality: Number(event.target.value) })
              }
            >
              {maxQualityChoices.map((height) => (
                <option key={height} value={height}>
                  {height === 0 ? "Original" : `${height}p`}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="playback-settings-toggle">
          <input
            type="checkbox"
            checked={preferences.autoplayNext}
            onChange={(event) => change({ ...preferences, autoplayNext: event.target.checked })}
          />
          Autoplay next episode
        </label>
        <label className="playback-settings-toggle">
          <input
            type="checkbox"
            checked={preferences.skipIntros}
            onChange={(event) => change({ ...preferences, skipIntros: event.target.checked })}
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
        <SubtitleAppearance preferences={preferences} onChange={change} />
      </section>
    </>
  );
}
