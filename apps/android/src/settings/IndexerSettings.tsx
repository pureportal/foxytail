import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { indexer_priority_update, integrations_list, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { Button, IconButton, listEndPadding, useStyles } from "../controls";
import { IndexerForm } from "./IndexerForm";
import { IntegrationCard } from "./IntegrationCard";

type Editing = { integration?: Integration } | null;

export function IndexerSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [indexers, setIndexers] = useState<Integration[] | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const refresh = useCallback(async () => {
    const integrations = await integrations_list(api);
    setIndexers(integrations.filter((integration) => integration.kind === "newznab"));
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  const move = (list: Integration[], index: number, offset: -1 | 1) =>
    void run(async () => {
      const order = list.map((integration) => integration.id);
      [order[index], order[index + offset]] = [order[index + offset]!, order[index]!];
      await indexer_priority_update(api, { indexer_ids: order });
      await refresh();
    });
  return (
    <ScrollView contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}>
      <View style={styles.row}>
        <Button title="Add indexer" icon="plus" primary action={() => setEditing({})} />
      </View>
      {indexers?.map((integration, index) => (
        <IntegrationCard
          key={integration.id}
          api={api}
          integration={integration}
          run={run}
          refresh={refresh}
          detail={integration.base_url}
          actions={
            <>
              {indexers.length > 1 && (
                <>
                  <IconButton
                    icon="arrowUp"
                    label={`Move ${integration.name} up`}
                    disabled={index === 0}
                    action={() => move(indexers, index, -1)}
                  />
                  <IconButton
                    icon="arrowDown"
                    label={`Move ${integration.name} down`}
                    disabled={index === indexers.length - 1}
                    action={() => move(indexers, index, 1)}
                  />
                </>
              )}
              <Button title="Edit" icon="edit" action={() => setEditing({ integration })} />
            </>
          }
        />
      ))}
      {editing && (
        <IndexerForm
          api={api}
          integration={editing.integration}
          run={run}
          refresh={refresh}
          close={() => setEditing(null)}
        />
      )}
    </ScrollView>
  );
}
