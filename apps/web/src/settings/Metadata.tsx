import { useCallback, useEffect, useState } from "react";
import { allPages, list_integrations, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import {
  enableMetadataProvider,
  metadataCacheSeconds,
  metadataIntegrations,
  metadataProviderNeedsSetup,
  metadataProviders,
  saveMetadataProvider,
  type MetadataProvider,
} from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Modal } from "../Modal";
import { useAdvanced } from "./advanced";
import { ArtworkRefreshSettings } from "./ArtworkRefresh";
import { IntegrationRow } from "./IntegrationRow";
import { PageSpinner } from "../Spinner";

function ContactField({ defaultValue }: { defaultValue?: string | null }) {
  return (
    <label className="full-width">
      Contact email
      <input
        name="contact"
        type="email"
        required
        maxLength={254}
        defaultValue={defaultValue ?? undefined}
      />
    </label>
  );
}

function ProviderEdit({
  api,
  provider,
  integration,
  refresh,
}: {
  api: Api;
  provider: MetadataProvider;
  integration?: Integration;
  refresh: () => Promise<void>;
}) {
  return (
    <ActionDialog label="Edit" icon="edit" title={`Edit ${provider.name}`} iconOnly>
      {(close) => (
        <ActionForm
          label="Save provider"
          success="Saved"
          onSaved={close}
          action={async (data) => {
            await saveMetadataProvider(api, provider, integration, {
              url: String(data.get("url") ?? ""),
              secret: String(data.get("secret") ?? ""),
              cacheHours: String(data.get("cache_hours")),
              contact: String(data.get("contact") ?? ""),
            });
            await refresh();
          }}
        >
          <label className="full-width">
            URL
            <input
              name="url"
              required
              maxLength={2048}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              defaultValue={integration?.baseUrl ?? provider.url}
            />
          </label>
          {(provider.kind === "tmdb" || provider.keyUrl) && (
            <label className="full-width">
              API key
              <input
                name="secret"
                type="password"
                required={Boolean(provider.keyUrl) && !integration}
                maxLength={4096}
                autoComplete="new-password"
                placeholder="Unchanged"
              />
            </label>
          )}
          {provider.kind === "musicbrainz" && <ContactField defaultValue={integration?.contact} />}
          {!provider.keyUrl && (
            <label className="full-width">
              Cache duration (hours)
              <input
                name="cache_hours"
                type="number"
                min={0}
                max={24}
                step="any"
                required
                defaultValue={(integration?.cacheTtlSeconds ?? metadataCacheSeconds) / 3600}
              />
            </label>
          )}
        </ActionForm>
      )}
    </ActionDialog>
  );
}

function UnconfiguredProvider({
  api,
  provider,
  run,
  refresh,
}: {
  api: Api;
  provider: MetadataProvider;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const advanced = useAdvanced();
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const create = async (setup?: { secret?: string; contact?: string }) => {
    await enableMetadataProvider(api, provider, setup);
    await refresh();
  };
  const enable = () => {
    if (metadataProviderNeedsSetup(provider)) {
      setAsking(true);
      return;
    }
    setSaving(true);
    void run(async () => {
      try {
        await create();
      } finally {
        setSaving(false);
      }
    });
  };
  return (
    <li className="setting-row integration-row">
      <div className="setting-row-text">
        <h3>{provider.name}</h3>
        <p>{provider.detail}</p>
      </div>
      <div className="setting-row-control">
        {advanced && <ProviderEdit api={api} provider={provider} refresh={refresh} />}
      </div>
      <input
        type="checkbox"
        role="switch"
        aria-label={provider.name}
        checked={saving || asking}
        disabled={saving}
        onChange={enable}
      />
      {asking && (
        <Modal title={`Enable ${provider.name}`} onClose={() => setAsking(false)}>
          <ActionForm
            label={`Enable ${provider.name}`}
            success="Enabled"
            onSaved={() => setAsking(false)}
            action={(data) =>
              create({
                secret: String(data.get("secret") ?? ""),
                contact: String(data.get("contact") ?? ""),
              })
            }
          >
            {provider.keyUrl ? (
              <>
                <label className="full-width">
                  API key
                  <input
                    name="secret"
                    type="password"
                    required
                    maxLength={4096}
                    autoComplete="new-password"
                  />
                </label>
                <a href={provider.keyUrl} target="_blank" rel="noreferrer">
                  Get an {provider.name} API key
                </a>
              </>
            ) : (
              <ContactField />
            )}
          </ActionForm>
        </Modal>
      )}
    </li>
  );
}

export function MetadataSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const advanced = useAdvanced();
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const refresh = useCallback(async () => {
    const integrations = await allPages((query) => list_integrations(api, query));
    setIntegrations(metadataIntegrations(integrations));
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  if (!integrations) return <PageSpinner label="Loading metadata providers" />;
  return (
    <div className="settings-list">
      <ul className="setting-rows">
        {metadataProviders.map((provider) => {
          const configured = integrations.filter(
            (integration) => integration.kind === provider.kind,
          );
          return configured.length ? (
            configured.map((integration) => (
              <IntegrationRow
                key={integration.id}
                api={api}
                integration={integration}
                run={run}
                refresh={refresh}
                detail={provider.detail}
                actions={
                  (advanced || provider.keyUrl) && (
                    <ProviderEdit
                      api={api}
                      provider={provider}
                      integration={integration}
                      refresh={refresh}
                    />
                  )
                }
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
      </ul>
      <ArtworkRefreshSettings api={api} run={run} />
    </div>
  );
}
