import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Keyboard, View } from "react-native";
import { allPages, list_integrations, type Api } from "@foxytail/sdk";
import type { Integration, Item } from "@foxytail/contracts";
import {
  MetadataRefresh,
  metadataMatchEntity,
  metadataMatchProviders,
  metadataMatchValid,
  metadataReferenceLabel,
} from "@foxytail/features";
import { Button, Field, useStyles } from "../controls";
import { Choice } from "../Choice";
import { Text } from "../ThemedText";

export function MetadataProvider({
  api,
  item,
  run,
  onRefresh,
}: {
  api: Api;
  item: Item;
  run: (work: () => Promise<void>) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const styles = useStyles();
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const [selected, setSelected] = useState("");
  const [reference, setReference] = useState("");
  const [locale, setLocale] = useState("en");
  const refresh = useMemo(() => new MetadataRefresh(api, item.id), [api, item.id]);
  const state = useSyncExternalStore(refresh.subscribe, refresh.getSnapshot);
  useEffect(() => () => refresh.clear(), [refresh]);
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      const matching = metadataMatchProviders(
        await allPages((query) => list_integrations(api, query)),
        item.kind,
      );
      if (disposed) return;
      setIntegrations(matching);
      setSelected(matching[0]?.id ?? "");
    });
    return () => {
      disposed = true;
    };
  }, [api, item.kind]);
  if (!integrations) return null;
  const integration = integrations.find((integration) => integration.id === selected);
  if (!integration)
    return (
      <Text style={styles.muted}>
        Enable TMDB, MusicBrainz or AniList in Settings to match metadata.
      </Text>
    );
  const entity = metadataMatchEntity(integration.kind, item.kind);
  const locked = state.running || state.cancelling;
  return (
    <View style={styles.form}>
      <Choice
        label="Metadata provider"
        value={selected}
        disabled={locked}
        options={integrations.map((integration) => ({
          id: integration.id,
          label: integration.name,
        }))}
        change={(value) => {
          setSelected(value);
          setReference("");
        }}
      />
      <Field
        label={metadataReferenceLabel(entity)}
        value={reference}
        maxLength={36}
        editable={!locked}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={entity === "recording" ? "default" : "number-pad"}
        onChangeText={setReference}
      />
      <Field
        label="Language"
        value={locale}
        maxLength={35}
        editable={!locked}
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={setLocale}
      />
      <View style={styles.row}>
        {state.running ? (
          <Button
            icon="close"
            title="Cancel refresh"
            alternatives={["Refresh metadata"]}
            busy={state.cancelling}
            action={() =>
              void run(async () => {
                if (await refresh.cancel()) await onRefresh();
              })
            }
          />
        ) : (
          <Button
            icon="refresh"
            title="Refresh metadata"
            alternatives={["Cancel refresh"]}
            busy={state.cancelling}
            disabled={!metadataMatchValid(integration.kind, reference, locale)}
            action={() =>
              void run(async () => {
                Keyboard.dismiss();
                if (
                  await refresh.refresh({
                    integrationId: integration.id,
                    reference: { entity, id: reference.trim(), locale },
                  })
                )
                  await onRefresh();
              })
            }
          />
        )}
      </View>
    </View>
  );
}
