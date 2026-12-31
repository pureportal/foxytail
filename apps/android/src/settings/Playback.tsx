import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { Choice } from "../Choice";
import { Button, Check, useStyles } from "../controls";
import { useDeviceSettings, useDeviceSettingsState } from "../deviceSettingsContext";
import { Text } from "../ThemedText";
import { PlaybackLanguagesFields } from "./PlaybackLanguages";
import { SubtitleAppearance } from "./SubtitleAppearance";
import {
  bufferAheadChoices,
  bufferBehindChoices,
  maxQualityChoices,
  readPlaybackPreferences,
  savePlaybackPreferences,
  type PlaybackPreferences,
} from "../playbackPreferences";

export function PlaybackFields({
  preferences,
  change,
  run,
  bufferLimited,
  local = true,
  systemSubtitles = true,
}: {
  preferences: PlaybackPreferences;
  change: (preferences: PlaybackPreferences) => void;
  run: (work: () => Promise<void>) => Promise<void>;
  bufferLimited: boolean;
  local?: boolean;
  systemSubtitles?: boolean;
}) {
  const styles = useStyles();
  const recommended = bufferLimited && preferences.bufferBehind > 0;
  return (
    <>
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
      <Choice
        label="Buffer ahead"
        value={String(preferences.bufferAhead)}
        options={bufferAheadChoices.map((seconds) => ({
          id: String(seconds),
          label: `${seconds} seconds`,
        }))}
        change={(value) =>
          change({
            ...preferences,
            bufferAhead: Number(value) as PlaybackPreferences["bufferAhead"],
          })
        }
      />
      <Choice
        label="Keep behind"
        value={String(preferences.bufferBehind)}
        options={bufferBehindChoices.map((seconds) => ({
          id: String(seconds),
          label: `${seconds} seconds`,
        }))}
        change={(value) =>
          change({
            ...preferences,
            bufferBehind: Number(value) as PlaybackPreferences["bufferBehind"],
          })
        }
      />
      {bufferLimited && (
        <View
          accessibilityRole={recommended ? "alert" : undefined}
          accessibilityElementsHidden={!recommended}
          importantForAccessibility={recommended ? "auto" : "no-hide-descendants"}
          style={{ gap: 8, opacity: recommended ? 1 : 0 }}
        >
          <Text style={styles.text}>
            Playback keeps pausing to buffer because Keep behind uses this device's memory.
          </Text>
          <View style={styles.row}>
            <Button
              primary
              hidden={!recommended}
              title="Set Keep behind to 0 seconds"
              action={() => change({ ...preferences, bufferBehind: 0 })}
            />
          </View>
        </View>
      )}
      <SubtitleAppearance
        preferences={preferences}
        change={change}
        run={run}
        local={local}
        systemStyle={systemSubtitles}
      />
    </>
  );
}

export function PlaybackSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const sync = useDeviceSettings();
  const state = useDeviceSettingsState(sync);
  const [preferences, setPreferences] = useState<PlaybackPreferences | null>(null);
  useEffect(() => {
    const load = () => void run(async () => setPreferences(await readPlaybackPreferences()));
    load();
    return sync?.subscribe(load);
  }, [run, sync]);
  const change = (next: PlaybackPreferences) =>
    void run(async () => {
      await savePlaybackPreferences(next);
      setPreferences(next);
      await sync?.sync();
    });
  return (
    <ScrollView contentContainerStyle={styles.form}>
      <PlaybackLanguagesFields api={api} run={run}>
        {preferences && (
          <PlaybackFields
            preferences={preferences}
            change={change}
            run={run}
            bufferLimited={Boolean(state?.bufferLimited)}
          />
        )}
      </PlaybackLanguagesFields>
    </ScrollView>
  );
}
