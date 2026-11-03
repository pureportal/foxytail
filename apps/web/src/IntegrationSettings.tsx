import { useCallback, useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { IntegrationRow } from "./IntegrationRow";
import type { Integration } from "@foxytail/contracts";
import { ActionForm } from "./ActionForm";
import { Disclosure } from "./Disclosure";
import { ActionDialog } from "./ActionDialog";

export function IntegrationSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [kind, setKind] = useState("sabnzbd");
  const refresh = useCallback(
    async () =>
      setIntegrations(
        (await api.request<Integration[]>("/api/v1/integrations")).filter(
          (integration) => integration.kind !== "tmdb",
        ),
      ),
    [api],
  );
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  return (
    <section>
      <div className="section-heading">
        <h2>Integrations</h2>
        <ActionDialog label="Add integration" icon="plus">
          {(close) => (
            <ActionForm
              onSaved={close}
              label="Add integration"
              success="Integration added."
              reset
              action={async (data) => {
                await api.request("/api/v1/integrations", "POST", {
                  kind: data.get("kind"),
                  name: data.get("name"),
                  base_url: data.get("url"),
                  secret: String(data.get("secret") ?? ""),
                  options: {
                    ...(kind === "musicbrainz" ? { contact: data.get("contact") } : {}),
                    cache_ttl_seconds: Number(data.get("cache_ttl_seconds") ?? 0),
                    ...(kind === "sabnzbd" && String(data.get("local_root") ?? "").trim()
                      ? {
                          download_path: {
                            remote_root: String(data.get("remote_root")),
                            local_root: String(data.get("local_root")),
                          },
                        }
                      : {}),
                  },
                });
                setKind("sabnzbd");
                await refresh();
              }}
            >
              <label>
                Name
                <input name="name" required maxLength={80} />
              </label>
              <label>
                Provider
                <select name="kind" value={kind} onChange={(event) => setKind(event.target.value)}>
                  <option value="sabnzbd">SABnzbd</option>
                  <option value="musicbrainz">MusicBrainz</option>
                  <option value="anilist">AniList</option>
                  <option value="newznab">Indexer (Newznab)</option>
                </select>
              </label>
              {kind === "musicbrainz" && (
                <label>
                  Contact email
                  <input name="contact" type="email" required maxLength={254} />
                </label>
              )}
              {["musicbrainz", "anilist"].includes(kind) && (
                <Disclosure>
                  <label>
                    Cache duration (seconds)
                    <input
                      name="cache_ttl_seconds"
                      type="number"
                      min={0}
                      max={86400}
                      defaultValue={0}
                    />
                  </label>
                </Disclosure>
              )}
              <label>
                URL
                <input type="url" name="url" required maxLength={2048} />
              </label>
              {!["musicbrainz", "anilist"].includes(kind) && (
                <label>
                  API key
                  <input
                    name="secret"
                    type="password"
                    maxLength={4096}
                    autoComplete="new-password"
                  />
                </label>
              )}
              {kind === "sabnzbd" && (
                <Disclosure
                  label="Different folders on this server"
                  expandedLabel="Different folders on this server"
                >
                  <label>
                    SABnzbd completed folder
                    <input name="remote_root" maxLength={4096} spellCheck={false} />
                  </label>
                  <label>
                    Same folder on this server
                    <input name="local_root" maxLength={4096} spellCheck={false} />
                  </label>
                </Disclosure>
              )}
            </ActionForm>
          )}
        </ActionDialog>
      </div>
      <ul className="rows">
        {integrations.map((integration) => (
          <IntegrationRow
            key={integration.id}
            api={api}
            integration={integration}
            run={run}
            refresh={refresh}
          />
        ))}
      </ul>
    </section>
  );
}
