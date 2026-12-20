import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { get_wanted_settings, update_wanted_settings, type Api } from "@foxytail/sdk";
import type { ReleasePreferences, Wanted, WantedSettings } from "@foxytail/contracts";
import {
  parseWordList,
  planFeatures,
  wantedListFields,
  wordList,
  type WantedListField,
} from "@foxytail/features";
import { Button, Field, listEndPadding, useStyles } from "../controls";
import { UpgradeButton } from "../plan/UpgradeButton";
import { useLocked } from "../plan/usePlan";
import { Text } from "../ThemedText";
import { QualityFeatures, YesNo } from "./QualityFeatures";
import { QualityVersions } from "./QualityVersions";

type Lists = Record<WantedListField, string>;

export function QualitySettings({
  api,
  restricted,
  run,
}: {
  api: Api;
  restricted: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [stored, setStored] = useState<Wanted | null>(null);
  const [draft, setDraft] = useState<WantedSettings | null>(null);
  const [lists, setLists] = useState<Lists | null>(null);
  const [listsOpen, setListsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const upgradesLocked = useLocked(api, planFeatures.qualityUpgrades);
  const accept = useCallback((value: Wanted) => {
    setStored(value);
    setDraft(value.settings);
    setLists(
      Object.fromEntries(
        wantedListFields.map(([field]) => [field, wordList(value.settings.preferences[field])]),
      ) as Lists,
    );
  }, []);
  useEffect(() => {
    void run(async () => accept(await get_wanted_settings(api)));
  }, [api, run, accept]);
  if (!draft || !lists || !stored) return null;
  const preferences: ReleasePreferences = {
    ...draft.preferences,
    ...Object.fromEntries(wantedListFields.map(([field]) => [field, parseWordList(lists[field])])),
  };
  const next: WantedSettings = { ...draft, preferences };
  const dirty = JSON.stringify(next) !== JSON.stringify(stored.settings);
  const edit = (value: WantedSettings) => {
    setSaved(false);
    setDraft(value);
  };
  const save = () => {
    setBusy(true);
    void run(async () => {
      try {
        accept(await update_wanted_settings(api, { settings: next, revision: stored.revision }));
        setSaved(true);
      } finally {
        setBusy(false);
      }
    });
  };
  return (
    <ScrollView
      contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      <Text accessibilityRole="header" style={styles.section}>
        Versions
      </Text>
      <QualityVersions draft={draft} restricted={restricted} edit={edit} />
      <View style={[styles.item, styles.row, { gap: 10 }]}>
        <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
          <Text style={styles.label}>Upgrade movies and series</Text>
          <Text style={styles.muted}>
            Replaces a movie or episode when a clearly better release appears. The old file is
            deleted.
          </Text>
        </View>
        {upgradesLocked && !stored.settings.upgrades ? (
          <UpgradeButton />
        ) : (
          <YesNo
            label="Upgrade movies and series"
            value={draft.upgrades ?? false}
            change={(upgrades) => edit({ ...draft, upgrades })}
          />
        )}
      </View>
      <Text accessibilityRole="header" style={styles.section}>
        Preferences
      </Text>
      <Text style={styles.muted}>Higher matters more.</Text>
      <QualityFeatures
        preferences={draft.preferences}
        change={(value) => edit({ ...draft, preferences: value })}
      />
      <View style={styles.row}>
        <Button
          title="Groups and words"
          icon="chevronRight"
          selected={listsOpen}
          action={() => setListsOpen(!listsOpen)}
        />
      </View>
      {listsOpen && (
        <>
          {wantedListFields.map(([field, label]) => (
            <Field
              key={field}
              label={label}
              value={lists[field]}
              maxLength={3000}
              autoCorrect={false}
              onChangeText={(value) => {
                setSaved(false);
                setLists({ ...lists, [field]: value });
              }}
            />
          ))}
          <Text style={styles.muted}>Separate entries with commas.</Text>
        </>
      )}
      <View style={styles.row}>
        <Button title="Save" primary disabled={!dirty} busy={busy} action={save} />
        {dirty && <Button title="Discard changes" disabled={busy} action={() => accept(stored)} />}
        {saved && !dirty && (
          <Text accessibilityLiveRegion="polite" style={styles.muted}>
            Saved
          </Text>
        )}
      </View>
    </ScrollView>
  );
}
