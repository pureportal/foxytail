import { useEffect, useState } from "react";
import { View } from "react-native";
import type { LanguageDefaults, PlaybackLanguages, SubtitleMode } from "@foxytail/contracts";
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
import { Choice } from "../Choice";
import { Check, Chip, useStyles } from "../controls";
import { Text } from "../ThemedText";

function LanguageList({
  label,
  emptyName,
  languages,
  change,
}: {
  label: string;
  emptyName: string;
  languages: string[];
  change: (languages: string[]) => void;
}) {
  const styles = useStyles();
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.text}>{label}</Text>
      <View style={[styles.row, { gap: 8 }]}>
        {languages.map((tag) => {
          const name = languageName(tag) || tag;
          return (
            <Chip
              key={tag}
              title={name}
              label={`Remove ${name}`}
              icon="close"
              selected
              action={() => change(languages.filter((language) => language !== tag))}
            />
          );
        })}
        <Choice
          chip
          label={languages.length ? "Add language" : emptyName}
          value=""
          options={languageOptions("")
            .filter(({ tag }) => !languages.includes(tag))
            .map(({ tag, name }) => ({ id: tag, label: name }))}
          change={(tag) => change([...languages, tag])}
        />
      </View>
    </View>
  );
}

function CategoryLanguages({
  category,
  languages,
  change,
}: {
  category: LanguageCategory;
  languages: LanguageDefaults;
  change: (languages: LanguageDefaults) => void;
}) {
  const styles = useStyles();
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={styles.section}>
        {languageCategoryNames[category]}
      </Text>
      <LanguageList
        label="Audio"
        emptyName="Original"
        languages={languages.audioLanguages}
        change={(audio_languages) => change({ ...languages, audioLanguages: audio_languages })}
      />
      <Choice<SubtitleMode>
        label="Subtitles"
        value={languages.subtitleMode}
        options={subtitleModes.map(({ mode, name }) => ({ id: mode, label: name }))}
        change={(subtitle_mode) => change({ ...languages, subtitleMode: subtitle_mode })}
      />
      {subtitleLanguagesApply(languages.subtitleMode) && (
        <>
          <LanguageList
            label="Subtitle languages"
            emptyName="Same as audio"
            languages={languages.subtitleLanguages}
            change={(subtitle_languages) =>
              change({ ...languages, subtitleLanguages: subtitle_languages })
            }
          />
          <Check
            label="Prefer SDH"
            value={languages.hearingImpaired}
            change={(hearing_impaired) =>
              change({ ...languages, hearingImpaired: hearing_impaired })
            }
          />
        </>
      )}
    </View>
  );
}

export function PlaybackLanguagesFields({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [languages, setLanguages] = useState<PlaybackLanguages | null>(null);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const loaded = await get_playback_languages(api);
      if (active) setLanguages(loaded);
    });
    return () => {
      active = false;
    };
  }, [api, run]);
  if (!languages) return null;
  return (
    <>
      {languageCategories.map((category) => (
        <CategoryLanguages
          key={category}
          category={category}
          languages={languages[category]}
          change={(changed) => {
            const next = { ...languages, [category]: changed };
            setLanguages(next);
            void run(async () => {
              await update_playback_languages(api, next);
            });
          }}
        />
      ))}
    </>
  );
}
