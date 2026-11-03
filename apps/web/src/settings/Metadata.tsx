import { useCallback, useEffect, useState } from "react";
import { integrations_list, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { integrationUrl } from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Modal } from "../Modal";
import { useAdvanced } from "./advanced";
import { IntegrationCard } from "./IntegrationCard";

type ProviderKind = "tmdb" | "anilist" | "musicbrainz";

const providers: { kind: ProviderKind; name: string; detail: string; url: string }[] = [
  { kind: "tmdb", name: "TMDB", detail: "Movies and series", url: "https://api.themoviedb.org" },
  { kind: "anilist", name: "AniList", detail: "Anime", url: "https://graphql.anilist.co" },
  { kind: "musicbrainz", name: "MusicBrainz", detail: "Music", url: "https://musicbrainz.org" },
];
const defaultCacheSeconds = 86400;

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

function ProviderForm({
  api,
  integration,
  refresh,
  onSaved,
}: {
  api: Api;
  integration: Integration;
  refresh: () => Promise<void>;
  onSaved: () => void;
}) {
  return (
    <ActionForm
      label="Save provider"
      success="Saved."
      onSaved={onSaved}
      action={async (data) => {
        const secret = String(data.get("secret") ?? "");
        await api.request(`/api/v1/integrations/${integration.id}`, "PUT", {
          name: integration.name,
          base_url: integrationUrl(String(data.get("url") ?? ""), integration.kind),
          ...(secret ? { secret } : {}),
          options: {
            cache_ttl_seconds: Math.round(Number(data.get("cache_hours")) * 3600),
            ...(integration.kind === "musicbrainz" ? { contact: data.get("contact") } : {}),
          },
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
          defaultValue={integration.base_url}
        />
      </label>
      {integration.kind === "tmdb" && (
        <label className="full-width">
          API key
          <input
            name="secret"
            type="password"
            maxLength={4096}
            autoComplete="new-password"
            placeholder="Unchanged"
          />
        </label>
      )}
      {integration.kind === "musicbrainz" && <ContactField defaultValue={integration.contact} />}
      <label className="full-width">
        Cache duration (hours)
        <input
          name="cache_hours"
          type="number"
          min={0}
          max={24}
          step="any"
          required
          defaultValue={(integration.cache_ttl_seconds ?? 0) / 3600}
        />
      </label>
    </ActionForm>
  );
}

function DisabledProvider({
  api,
  provider,
  run,
  refresh,
}: {
  api: Api;
  provider: (typeof providers)[number];
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const create = async (options: Record<string, unknown>) => {
    await api.request("/api/v1/integrations", "POST", {
      kind: provider.kind,
      name: provider.name,
      base_url: provider.url,
      secret: "",
      options: { cache_ttl_seconds: defaultCacheSeconds, ...options },
    });
    await refresh();
  };
  const enable = () => {
    if (provider.kind === "musicbrainz") {
      setAsking(true);
      return;
    }
    setSaving(true);
    void run(async () => {
      try {
        await create({});
      } finally {
        setSaving(false);
      }
    });
  };
  return (
    <li className="integration-card">
      <div className="integration-card-header">
        <div className="integration-card-title">
          <h3>{provider.name}</h3>
          <p>{provider.detail}</p>
        </div>
        <label className="switch-field">
          <input
            type="checkbox"
            role="switch"
            checked={saving || asking}
            disabled={saving}
            onChange={enable}
          />
          Enabled
        </label>
      </div>
      {asking && (
        <Modal title={`Enable ${provider.name}`} onClose={() => setAsking(false)}>
          <ActionForm
            label={`Enable ${provider.name}`}
            success="Enabled."
            onSaved={() => setAsking(false)}
            action={(data) => create({ contact: data.get("contact") })}
          >
            <ContactField />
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
    const integrations = await integrations_list(api);
    setIntegrations(
      integrations.filter((integration) =>
        providers.some((provider) => provider.kind === integration.kind),
      ),
    );
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  return (
    <section className="settings-list" aria-busy={!integrations}>
      <h2 className="settings-page-title">Metadata providers</h2>
      {integrations && (
        <ul className="integration-list">
          {providers.map((provider) => {
            const configured = integrations.filter(
              (integration) => integration.kind === provider.kind,
            );
            return configured.length ? (
              configured.map((integration) => (
                <IntegrationCard
                  key={integration.id}
                  api={api}
                  integration={integration}
                  run={run}
                  refresh={refresh}
                  detail={provider.detail}
                  removable={false}
                  actions={
                    advanced && (
                      <ActionDialog label="Edit" icon="edit" title={`Edit ${integration.name}`}>
                        {(close) => (
                          <ProviderForm
                            api={api}
                            integration={integration}
                            refresh={refresh}
                            onSaved={close}
                          />
                        )}
                      </ActionDialog>
                    )
                  }
                />
              ))
            ) : (
              <DisabledProvider
                key={provider.kind}
                api={api}
                provider={provider}
                run={run}
                refresh={refresh}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}
