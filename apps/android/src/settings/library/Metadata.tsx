import { useCallback, useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { allPages, list_integrations, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { metadataIntegrations, metadataProviders } from "@foxytail/features";
import { listEndPadding, Loading, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { ArtworkRefreshSettings } from "./ArtworkRefresh";
import { ConfiguredProvider, UnconfiguredProvider } from "./MetadataProviderCard";
import type { Run } from "./actions";

export function MetadataSettings({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const [settled, setSettled] = useState(false);
  const refresh = useCallback(async () => {
    setIntegrations(metadataIntegrations(await allPages((query) => list_integrations(api, query))));
  }, [api]);
  useEffect(() => {
    void run(refresh).finally(() => setSettled(true));
  }, [run, refresh]);
  return (
    <ScrollView
      contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      <Text accessibilityRole="header" style={styles.section}>
        Metadata providers
      </Text>
      {!settled && <Loading />}
      {integrations &&
        metadataProviders.map((provider) => {
          const configured = integrations.filter(
            (integration) => integration.kind === provider.kind,
          );
          return configured.length ? (
            configured.map((integration) => (
              <ConfiguredProvider
                key={integration.id}
                api={api}
                provider={provider}
                integration={integration}
                run={run}
                refresh={refresh}
              />
            ))
          ) : (
            <UnconfiguredProvider
              key={provider.kind}
              api={api}
              provider={provider}
              run={run}
              refresh={refresh}
            />
          );
        })}
      {settled && <ArtworkRefreshSettings api={api} run={run} />}
    </ScrollView>
  );
}
