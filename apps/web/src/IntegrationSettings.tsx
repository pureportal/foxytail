import { useCallback, useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { IntegrationRow } from "./IntegrationRow";
import type { Integration } from "@foxytail/contracts";
import { integrationUrl } from "@foxytail/features";
import { ActionForm } from "./ActionForm";
import { IntegrationFields, downloadFolders } from "./IntegrationFields";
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
                const folders = downloadFolders(data);
                await api.request("/api/v1/integrations", "POST", {
                  kind,
                  name: data.get("name"),
                  base_url: integrationUrl(String(data.get("url") ?? ""), kind),
                  secret: String(data.get("secret") ?? ""),
                  options: {
                    ...(kind === "musicbrainz" ? { contact: data.get("contact") } : {}),
                    cache_ttl_seconds: Number(data.get("cache_ttl_seconds") ?? 0),
                    ...(kind === "sabnzbd" && folders ? { download_path: folders } : {}),
                  },
                });
                setKind("sabnzbd");
                await refresh();
              }}
            >
              <IntegrationFields kind={kind} onKind={setKind} />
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
