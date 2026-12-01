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
import {
  profile_playback_languages,
  profile_playback_languages_update,
  type Api,
} from "@foxytail/sdk";
import { Icon } from "../Icon";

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
  const subtitlesShown = subtitleLanguagesApply(languages.subtitle_mode);
  return (
    <fieldset className="playback-languages">
      <legend>{languageCategoryNames[category]}</legend>
      <LanguageList
        label="Audio"
        addLabel="Add audio language"
        emptyName="Original"
        languages={languages.audio_languages}
        onChange={(audio_languages) => onChange({ ...languages, audio_languages })}
      />
      <label>
        Subtitles
        <select
          value={languages.subtitle_mode}
          onChange={(event) =>
            onChange({
              ...languages,
              subtitle_mode: event.target.value as LanguageDefaults["subtitle_mode"],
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
            languages={languages.subtitle_languages}
            onChange={(subtitle_languages) => onChange({ ...languages, subtitle_languages })}
          />
          <label className="playback-settings-toggle">
            <input
              type="checkbox"
              checked={languages.hearing_impaired}
              onChange={(event) =>
                onChange({ ...languages, hearing_impaired: event.target.checked })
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
    profile_playback_languages(api).then((loaded) => {
      if (active) setLanguages(loaded);
    }, loadFailed);
    return () => {
      active = false;
    };
  }, [api]);
  if (!languages) return null;
  return (
    <section className="settings-section">
      <h2>Languages</h2>
      <div className="playback-settings-fields">
        {languageCategories.map((category) => (
          <CategoryLanguages
            key={category}
            category={category}
            languages={languages[category]}
            onChange={(changed) => {
              const next = { ...languages, [category]: changed };
              setLanguages(next);
              profile_playback_languages_update(api, next).catch(onError);
            }}
          />
        ))}
      </div>
    </section>
  );
}
