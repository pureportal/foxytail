import { useCallback, useEffect, useState } from "react";
import { integrations_list, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { integrationUrl } from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Modal } from "../Modal";
import { useAdvanced } from "./advanced";
import { IntegrationCard } from "./IntegrationCard";

type ProviderKind = "tmdb" | "omdb" | "mdblist" | "anilist" | "musicbrainz" | "openlibrary";
type Provider = { kind: ProviderKind; name: string; detail: string; url: string; keyUrl?: string };

const providers: Provider[] = [
  {
    kind: "omdb",
    name: "OMDb",
    detail: "IMDb, Rotten Tomatoes, Metacritic",
    url: "https://www.omdbapi.com",
    keyUrl: "https://www.omdbapi.com/apikey.aspx",
  },
  {
    kind: "mdblist",
    name: "MDBList",
    detail:
      "Trakt, Letterboxd, Rotten Tomatoes audience, Metacritic users, Roger Ebert, MyAnimeList",
    url: "https://api.mdblist.com",
    keyUrl: "https://mdblist.com/preferences/",
  },
  { kind: "tmdb", name: "TMDB", detail: "Movies and series", url: "https://api.themoviedb.org" },
  {
    kind: "anilist",
    name: "AniList",
    detail: "Anime and manga",
    url: "https://graphql.anilist.co",
  },
  { kind: "musicbrainz", name: "MusicBrainz", detail: "Music", url: "https://musicbrainz.org" },
  {
    kind: "openlibrary",
    name: "Open Library",
    detail: "Books and comics",
    url: "https://openlibrary.org",
  },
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

function createProvider(
  api: Api,
  provider: Provider,
  base_url: string,
  options: object,
  secret = "",
) {
  return api.request<{ id: string }>("/api/v1/integrations", "POST", {
    kind: provider.kind,
    name: provider.name,
    base_url,
    secret,
    options: {
      ...(provider.keyUrl ? {} : { cache_ttl_seconds: defaultCacheSeconds }),
      ...options,
    },
  });
}

function ProviderEdit({
  api,
  provider,
  integration,
  refresh,
}: {
  api: Api;
  provider: Provider;
  integration?: Integration;
  refresh: () => Promise<void>;
}) {
  return (
    <ActionDialog label="Edit" icon="edit" title={`Edit ${provider.name}`}>
      {(close) => (
        <ActionForm
          label="Save provider"
          success="Saved."
          onSaved={close}
          action={async (data) => {
            const secret = String(data.get("secret") ?? "");
            const base_url = integrationUrl(String(data.get("url") ?? ""));
            const options = {
              ...(provider.keyUrl
                ? {}
                : { cache_ttl_seconds: Math.round(Number(data.get("cache_hours")) * 3600) }),
              ...(provider.kind === "musicbrainz" ? { contact: data.get("contact") } : {}),
            };
            if (integration)
              await api.request(`/api/v1/integrations/${integration.id}`, "PUT", {
                name: integration.name,
                base_url,
                ...(secret ? { secret } : {}),
                options,
              });
            else {
              const { id } = await createProvider(api, provider, base_url, options, secret);
              await api.request(`/api/v1/integrations/${id}`, "PATCH", { enabled: false });
            }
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
              defaultValue={integration?.base_url ?? provider.url}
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
                defaultValue={(integration?.cache_ttl_seconds ?? defaultCacheSeconds) / 3600}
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
  provider: Provider;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const advanced = useAdvanced();
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const create = async (options: object, secret = "") => {
    await createProvider(api, provider, provider.url, options, secret);
    await refresh();
  };
  const enable = () => {
    if (provider.kind === "musicbrainz" || provider.keyUrl) {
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
      {advanced && (
        <div className="integration-card-actions">
          <ProviderEdit api={api} provider={provider} refresh={refresh} />
        </div>
      )}
      {asking && (
        <Modal title={`Enable ${provider.name}`} onClose={() => setAsking(false)}>
          <ActionForm
            label={`Enable ${provider.name}`}
            success="Enabled."
            onSaved={() => setAsking(false)}
            action={(data) =>
              provider.keyUrl
                ? create({}, String(data.get("secret") ?? "").trim())
                : create({ contact: data.get("contact") })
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
      )}
    </section>
  );
}
