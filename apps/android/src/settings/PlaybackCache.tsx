import { useEffect, useState } from "react";
import { View } from "react-native";
import { playback_cache_status, playback_cache_update, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import {
  gibibytes,
  playbackCacheChanged,
  playbackCacheDraft,
  playbackCacheInput,
  type PlaybackCacheDraft,
} from "@foxytail/features";
import { Button, Field, useStyles } from "../controls";
import { Text } from "../ThemedText";

type CacheStatus = components["schemas"]["CacheStatus"];
type Run = (work: () => Promise<void>) => Promise<void>;

const decimal = /^\d*\.?\d*$/;

function validDraft(draft: PlaybackCacheDraft) {
  const limit = Number(draft.limit);
  const reserve = Number(draft.reserve);
  const retention = Number(draft.retention);
  return (
    Object.values(draft).every((value) => value !== "" && decimal.test(value)) &&
    limit >= 1 &&
    limit <= 10240 &&
    reserve <= 10240 &&
    retention >= 1 / 60 &&
    retention <= 720
  );
}

export function PlaybackCache({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [status, setStatus] = useState<CacheStatus | null>(null);
  const [draft, setDraft] = useState<PlaybackCacheDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const apply = (next: CacheStatus) => {
    setStatus(next);
    setDraft(playbackCacheDraft(next.policy));
  };
  useEffect(() => {
    let active = true;
    void run(async () => {
      const next = await playback_cache_status(api);
      if (active) apply(next);
    });
    return () => {
      active = false;
    };
  }, [api, run]);
  if (!status || !draft) return null;
  const dirty = playbackCacheChanged(draft, status.policy);
  const edit = (change: Partial<PlaybackCacheDraft>) => {
    setSaved(false);
    setDraft({ ...draft, ...change });
  };
  const fields: [keyof PlaybackCacheDraft, string][] = [
    ["limit", "Cache limit (GiB)"],
    ["reserve", "Free-space reserve (GiB)"],
    ["retention", "Retention (hours)"],
  ];
  return (
    <View style={styles.form}>
      <Text accessibilityRole="header" style={styles.section}>
        Playback cache
      </Text>
      <Text style={styles.text}>{`Used ${gibibytes(status.used_bytes, 2)}`}</Text>
      <Text style={styles.text}>{`Reserved ${gibibytes(status.reserved_bytes, 2)}`}</Text>
      <Text style={styles.text}>{`Disk free ${gibibytes(status.free_bytes, 1)}`}</Text>
      {fields.map(([key, label]) => (
        <Field
          key={key}
          label={label}
          value={draft[key]}
          keyboardType="decimal-pad"
          maxLength={12}
          editable={!busy}
          onChangeText={(value) => edit({ [key]: value.replace(",", ".") })}
        />
      ))}
      <View style={styles.row}>
        <Button
          primary
          title="Save cache settings"
          busy={busy}
          disabled={!dirty || !validDraft(draft)}
          action={() => {
            setBusy(true);
            void run(async () => {
              try {
                const policy = await playback_cache_update(
                  api,
                  playbackCacheInput(draft, status.policy),
                );
                apply({ ...status, policy });
                setSaved(true);
              } finally {
                setBusy(false);
              }
            });
          }}
        />
        {dirty && (
          <Button
            title="Discard changes"
            disabled={busy}
            action={() => setDraft(playbackCacheDraft(status.policy))}
          />
        )}
        {saved && (
          <Text accessibilityRole="alert" style={styles.text}>
            Saved
          </Text>
        )}
      </View>
    </View>
  );
}
