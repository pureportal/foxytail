import { useEffect, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { languageOptions, languageTag } from "@foxytail/features";
import { Choice } from "../Choice";
import { Button, Check, useStyles } from "../controls";
import { Text } from "../ThemedText";
import {
  languageCategories,
  maxQualityChoices,
  readPlaybackPreferences,
  savePlaybackPreferences,
  type LanguageCategory,
  type LanguagePreference,
  type PlaybackPreferences,
} from "../playbackPreferences";

const categoryNames: Record<LanguageCategory, string> = {
  movies: "Movies",
  series: "Series",
  anime: "Anime",
};

const fileDefault = "default";
const subtitlesOff = "off";
const forcedOnly = "forced";

function languageChoices(selected: string) {
  return languageOptions(selected).map(({ tag, name }) => ({ id: tag, label: name }));
}

function LanguageFields({
  category,
  languages,
  change,
}: {
  category: LanguageCategory;
  languages: LanguagePreference;
  change: (languages: LanguagePreference) => void;
}) {
  const styles = useStyles();
  const audio = languageTag(languages.audioLanguage);
  const subtitles = languageTag(languages.subtitleLanguage);
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={styles.section}>
        {categoryNames[category]}
      </Text>
      <Choice
        label="Audio"
        value={audio || fileDefault}
        options={[{ id: fileDefault, label: "File default" }, ...languageChoices(audio)]}
        change={(value) =>
          change({ ...languages, audioLanguage: value === fileDefault ? "" : value })
        }
      />
      <Choice
        label="Subtitles"
        value={subtitles || (languages.forcedSubtitles ? forcedOnly : subtitlesOff)}
        options={[
          { id: subtitlesOff, label: "Off" },
          { id: forcedOnly, label: "Forced only" },
          ...languageChoices(subtitles),
        ]}
        change={(value) =>
          change({
            ...languages,
            subtitleLanguage: value === forcedOnly || value === subtitlesOff ? "" : value,
            forcedSubtitles: value !== subtitlesOff,
          })
        }
      />
    </View>
  );
}

export function PlaybackSettings({ run }: { run: (work: () => Promise<void>) => Promise<void> }) {
  const styles = useStyles();
  const [preferences, setPreferences] = useState<PlaybackPreferences | null>(null);
  useEffect(() => {
    void run(async () => setPreferences(await readPlaybackPreferences()));
  }, [run]);
  const change = (next: PlaybackPreferences) =>
    void run(async () => {
      await savePlaybackPreferences(next);
      setPreferences(next);
    });
  return (
    <ScrollView contentContainerStyle={styles.form}>
      {preferences && (
        <>
          {languageCategories.map((category) => (
            <LanguageFields
              key={category}
              category={category}
              languages={preferences.languages[category]}
              change={(languages) =>
                change({
                  ...preferences,
                  languages: { ...preferences.languages, [category]: languages },
                })
              }
            />
          ))}
          <Choice
            label="Maximum quality"
            value={String(preferences.maxQuality)}
            options={maxQualityChoices.map((height) => ({
              id: String(height),
              label: height === 0 ? "Original" : `${height}p`,
            }))}
            change={(value) =>
              change({
                ...preferences,
                maxQuality: Number(value) as PlaybackPreferences["maxQuality"],
              })
            }
          />
          <Check
            label="Autoplay next episode"
            value={preferences.autoplayNext}
            change={(autoplayNext) => change({ ...preferences, autoplayNext })}
          />
          <Check
            label="Skip intros and recaps"
            value={preferences.skipIntros}
            change={(skipIntros) => change({ ...preferences, skipIntros })}
          />
        </>
      )}
      <View style={styles.row}>
        <Button
          title="Subtitle style"
          icon="chevronRight"
          action={() => void run(() => Linking.sendIntent("android.settings.CAPTIONING_SETTINGS"))}
        />
      </View>
    </ScrollView>
  );
}
