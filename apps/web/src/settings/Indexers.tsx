import { useCallback, useEffect, useState } from "react";
import {
  allPages,
  create_integration,
  list_integrations,
  update_indexer_priority,
  update_integration,
  type Api,
} from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { integrationUrl } from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { IntegrationRow } from "./IntegrationRow";
import { PageSpinner } from "../Spinner";
import { SettingsActions } from "./SettingsPage";

function IndexerForm({
  api,
  integration,
  refresh,
  onSaved,
}: {
  api: Api;
  integration?: Integration;
  refresh: () => Promise<void>;
  onSaved: () => void;
}) {
  return (
    <ActionForm
      label={integration ? "Save indexer" : "Add indexer"}
      success={integration ? "Saved" : "Added"}
      onSaved={onSaved}
      action={async (data) => {
        const name = String(data.get("name") ?? "");
        const baseUrl = integrationUrl(String(data.get("url") ?? ""));
        const secret = String(data.get("secret") ?? "");
        if (integration)
          await update_integration(
            api,
            { id: integration.id },
            { name, baseUrl, ...(secret ? { secret } : {}) },
          );
        else await create_integration(api, { kind: "newznab", name, baseUrl, secret });
        await refresh();
      }}
    >
      <label>
        Name
        <input name="name" required maxLength={80} defaultValue={integration?.name} />
      </label>
      <label>
        URL
        <input
          name="url"
          required
          maxLength={2048}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          defaultValue={integration?.baseUrl}
        />
      </label>
      <label className="full-width">
        API key
        <input
          name="secret"
          type="password"
          required={!integration}
          maxLength={4096}
          autoComplete="new-password"
          placeholder={integration ? "Unchanged" : undefined}
        />
      </label>
    </ActionForm>
  );
}

export function IndexerSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [indexers, setIndexers] = useState<Integration[] | null>(null);
  const refresh = useCallback(async () => {
    const integrations = await allPages((query) => list_integrations(api, query));
    setIndexers(integrations.filter((integration) => integration.kind === "newznab"));
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  const move = (index: number, offset: -1 | 1) =>
    run(async () => {
      const order = indexers!.map((integration) => integration.id);
      [order[index], order[index + offset]] = [order[index + offset]!, order[index]!];
      await update_indexer_priority(api, { indexerIds: order });
      await refresh();
    });
  if (!indexers) return <PageSpinner label="Loading indexers" />;
  return (
    <>
      <SettingsActions>
        <ActionDialog label="Add indexer" icon="plus" primary>
          {(close) => <IndexerForm api={api} refresh={refresh} onSaved={close} />}
        </ActionDialog>
      </SettingsActions>
      {indexers.length === 0 ? (
        <div className="settings-empty">
          <p>No indexers</p>
        </div>
      ) : (
        <ol className="setting-rows" aria-label="Indexers">
          {indexers.map((integration, index) => (
            <IntegrationRow
              key={integration.id}
              removable
              api={api}
              integration={integration}
              run={run}
              refresh={refresh}
              detail={integration.baseUrl}
              actions={
                <>
                  {indexers.length > 1 && (
                    <>
                      <button
                        className="icon-button"
                        aria-label={`Move ${integration.name} up`}
                        disabled={index === 0}
                        onClick={() => void move(index, -1)}
                      >
                        <Icon name="arrowUp" />
                      </button>
                      <button
                        className="icon-button"
                        aria-label={`Move ${integration.name} down`}
                        disabled={index === indexers.length - 1}
                        onClick={() => void move(index, 1)}
                      >
                        <Icon name="arrowDown" />
                      </button>
                    </>
                  )}
                  <ActionDialog
                    label="Edit"
                    icon="edit"
                    title={`Edit ${integration.name}`}
                    iconOnly
                  >
                    {(close) => (
                      <IndexerForm
                        api={api}
                        integration={integration}
                        refresh={refresh}
                        onSaved={close}
                      />
                    )}
                  </ActionDialog>
                </>
              }
            />
          ))}
        </ol>
      )}
    </>
  );
}
