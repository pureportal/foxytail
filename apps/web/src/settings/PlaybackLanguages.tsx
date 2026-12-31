import { useEffect, useEffectEvent, useState } from "react";
import type { LanguageDefaults, PlaybackLanguages } from "@foxytail/contracts";
import {
  languageCategories,
  languageCategoryNames,
  languageName,
  languageOptions,
  subtitleLanguagesApply,
  subtitleModes,
  type LanguageCategory,
} from "@foxytail/features";
import { get_playback_languages, update_playback_languages, type Api } from "@foxytail/sdk";
import { Icon } from "../Icon";
import "./playback.css";

function LanguageList({
  label,
  addLabel,
  emptyName,
  languages,
  onChange,
}: {
  label: string;
  addLabel: string;
  emptyName: string;
  languages: string[];
  onChange: (languages: string[]) => void;
}) {
  return (
    <div className="language-list">
      <span>{label}</span>
      {languages.length > 0 && (
        <ol>
          {languages.map((tag) => (
            <li key={tag}>
              {languageName(tag) || tag}
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${languageName(tag) || tag}`}
                onClick={() => onChange(languages.filter((language) => language !== tag))}
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ol>
      )}
      <select
        aria-label={addLabel}
        value=""
        onChange={(event) => onChange([...languages, event.target.value])}
      >
        <option value="" disabled>
          {languages.length ? "Add language" : emptyName}
        </option>
        {languageOptions("")
          .filter(({ tag }) => !languages.includes(tag))
          .map(({ tag, name }) => (
            <option key={tag} value={tag}>
              {name}
            </option>
          ))}
      </select>
    </div>
  );
}

function CategoryLanguages({
  category,
  languages,
  onChange,
}: {
  category: LanguageCategory;
  languages: LanguageDefaults;
  onChange: (languages: LanguageDefaults) => void;
}) {
  const subtitlesShown = subtitleLanguagesApply(languages.subtitleMode);
  return (
    <fieldset className="playback-languages">
      <legend>{languageCategoryNames[category]}</legend>
      <LanguageList
        label="Audio"
        addLabel="Add audio language"
        emptyName="Original"
        languages={languages.audioLanguages}
        onChange={(audio_languages) => onChange({ ...languages, audioLanguages: audio_languages })}
      />
      <label>
        Subtitles
        <select
          value={languages.subtitleMode}
          onChange={(event) =>
            onChange({
              ...languages,
              subtitleMode: event.target.value as LanguageDefaults["subtitleMode"],
            })
          }
        >
          {subtitleModes.map(({ mode, name }) => (
            <option key={mode} value={mode}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {subtitlesShown && (
        <>
          <LanguageList
            label="Subtitle languages"
            addLabel="Add subtitle language"
            emptyName="Same as audio"
            languages={languages.subtitleLanguages}
            onChange={(subtitle_languages) =>
              onChange({ ...languages, subtitleLanguages: subtitle_languages })
            }
          />
          <label className="language-option">
            <input
              type="checkbox"
              checked={languages.hearingImpaired}
              onChange={(event) =>
                onChange({ ...languages, hearingImpaired: event.target.checked })
              }
            />
            Prefer SDH
          </label>
        </>
      )}
    </fieldset>
  );
}

export function PlaybackLanguagesSettings({
  api,
  onError,
}: {
  api: Api;
  onError: (error: unknown) => void;
}) {
  const [languages, setLanguages] = useState<PlaybackLanguages | null>(null);
  const loadFailed = useEffectEvent(onError);
  useEffect(() => {
    let active = true;
    get_playback_languages(api).then((loaded) => {
      if (active) setLanguages(loaded);
    }, loadFailed);
    return () => {
      active = false;
    };
  }, [api]);
  if (!languages) return null;
  return (
    <section className="settings-section">
      <h3>Languages</h3>
      <div className="playback-languages-list">
        {languageCategories.map((category) => (
          <CategoryLanguages
            key={category}
            category={category}
            languages={languages[category]}
            onChange={(changed) => {
              const next = { ...languages, [category]: changed };
              setLanguages(next);
              update_playback_languages(api, next).catch(onError);
            }}
          />
        ))}
      </div>
    </section>
  );
}
