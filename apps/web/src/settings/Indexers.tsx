import { useCallback, useEffect, useState } from "react";
import { integrations_list, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { integrationUrl } from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { IntegrationCard } from "./IntegrationCard";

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
      success={integration ? "Saved." : "Indexer added."}
      onSaved={onSaved}
      action={async (data) => {
        const name = String(data.get("name") ?? "");
        const base_url = integrationUrl(String(data.get("url") ?? ""), "newznab");
        const secret = String(data.get("secret") ?? "");
        if (integration)
          await api.request(`/api/v1/integrations/${integration.id}`, "PUT", {
            name,
            base_url,
            ...(secret ? { secret } : {}),
          });
        else
          await api.request("/api/v1/integrations", "POST", {
            kind: "newznab",
            name,
            base_url,
            secret,
          });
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
          defaultValue={integration?.base_url}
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
    const integrations = await integrations_list(api);
    setIndexers(integrations.filter((integration) => integration.kind === "newznab"));
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  return (
    <section className="settings-list" aria-busy={!indexers}>
      <div className="section-heading">
        <h2 className="settings-page-title">Indexers</h2>
        <ActionDialog label="Add indexer" icon="plus" primary>
          {(close) => <IndexerForm api={api} refresh={refresh} onSaved={close} />}
        </ActionDialog>
      </div>
      {Boolean(indexers?.length) && (
        <ul className="integration-list">
          {indexers!.map((integration) => (
            <IntegrationCard
              key={integration.id}
              api={api}
              integration={integration}
              run={run}
              refresh={refresh}
              detail={integration.base_url}
              actions={
                <ActionDialog label="Edit" icon="edit" title={`Edit ${integration.name}`}>
                  {(close) => (
                    <IndexerForm
                      api={api}
                      integration={integration}
                      refresh={refresh}
                      onSaved={close}
                    />
                  )}
                </ActionDialog>
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}
