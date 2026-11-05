import { useCallback, useEffect, useState } from "react";
import { integrations_list, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { integrationUrl, isDownloader } from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { useAdvanced } from "./advanced";
import { IntegrationCard } from "./IntegrationCard";
import { NativeDownloader } from "./NativeDownloader";
import { DownloaderAccess } from "./DownloaderAccess";

function folders(data: FormData) {
  if (!data.has("remote_root")) return undefined;
  const remote = String(data.get("remote_root")).trim();
  const local = String(data.get("local_root") ?? "").trim();
  return remote || local ? { remote_root: remote, local_root: local } : null;
}

function DownloaderForm({
  api,
  integration,
  refresh,
  onSaved,
}: {
  api: Api;
  integration?: Integration;
  refresh: () => Promise<void>;
  onSaved?: () => void;
}) {
  const advanced = useAdvanced();
  const [kind, setKind] = useState(integration?.kind ?? "foxytail");
  const showFolders = advanced || integration?.can_import === false;
  return (
    <ActionForm
      label={integration ? "Save downloader" : "Connect downloader"}
      success={integration ? "Saved." : "Connected."}
      onSaved={onSaved}
      action={async (data) => {
        const name = String(
          data.get("name") ?? integration?.name ?? (kind === "foxytail" ? "Foxytail" : "SABnzbd"),
        );
        const base_url = integrationUrl(String(data.get("url") ?? ""), kind);
        const secret = String(data.get("secret") ?? "");
        const download_path = folders(data);
        const options = download_path === undefined ? {} : { download_path };
        if (integration)
          await api.request(`/api/v1/integrations/${integration.id}`, "PUT", {
            name,
            base_url,
            ...(secret ? { secret } : {}),
            options,
          });
        else
          await api.request("/api/v1/integrations", "POST", {
            kind,
            name,
            base_url,
            secret,
            options: download_path ? { download_path } : {},
          });
        await refresh();
      }}
    >
      {!integration && (
        <label>
          Downloader
          <select
            aria-label="Downloader"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="foxytail">Foxytail</option>
            <option value="sabnzbd">SABnzbd</option>
          </select>
        </label>
      )}
      <label>
        Address
        <input
          name="url"
          required
          maxLength={2048}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="http://192.168.1.10:43996"
          defaultValue={integration?.base_url}
        />
      </label>
      <label>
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
      {advanced && (
        <label>
          Name
          <input
            name="name"
            required
            maxLength={80}
            defaultValue={integration?.name ?? (kind === "foxytail" ? "Foxytail" : "SABnzbd")}
          />
        </label>
      )}
      {showFolders && (
        <>
          <label>
            Completed folder
            <input
              name="remote_root"
              maxLength={4096}
              spellCheck={false}
              defaultValue={integration?.download_path?.remote_root}
            />
          </label>
          <label>
            Same folder on this server
            <input
              name="local_root"
              maxLength={4096}
              spellCheck={false}
              defaultValue={integration?.download_path?.local_root}
            />
          </label>
        </>
      )}
    </ActionForm>
  );
}

function CategoryField({
  api,
  integration,
  categories,
  run,
  refresh,
}: {
  api: Api;
  integration: Integration;
  categories: string[];
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const choices = [
    ...new Set(
      [...categories.filter((category) => category !== "*"), integration.category ?? ""].filter(
        Boolean,
      ),
    ),
  ];
  return (
    <label className="integration-field">
      Default category
      <select
        value={integration.category ?? ""}
        disabled={saving || !integration.enabled}
        onChange={(event) => {
          const category = event.target.value || null;
          setSaving(true);
          void run(async () => {
            try {
              await api.request(`/api/v1/integrations/${integration.id}`, "PUT", {
                name: integration.name,
                base_url: integration.base_url,
                options: { category },
              });
              await refresh();
            } finally {
              setSaving(false);
            }
          });
        }}
      >
        <option value="">Downloader default</option>
        {choices.map((category) => (
          <option key={category} value={category}>
            {category}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DownloaderSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const advanced = useAdvanced();
  const [services, setServices] = useState<Integration[] | null>(null);
  const refresh = useCallback(async () => {
    const integrations = await integrations_list(api);
    setServices(integrations.filter((integration) => isDownloader(integration.kind)));
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  return (
    <section
      className={services?.length ? "settings-list" : "settings-section"}
      aria-busy={!services}
    >
      <div className="section-heading">
        <h2 className="settings-page-title">Downloaders</h2>
        {advanced && Boolean(services?.length) && (
          <ActionDialog label="Add downloader" icon="plus">
            {(close) => <DownloaderForm api={api} refresh={refresh} onSaved={close} />}
          </ActionDialog>
        )}
      </div>
      {services?.length === 0 && <DownloaderForm api={api} refresh={refresh} />}
      {Boolean(services?.length) && (
        <ul className="integration-list">
          {services!.map((integration) => (
            <IntegrationCard
              key={integration.id}
              api={api}
              integration={integration}
              run={run}
              refresh={refresh}
              detail={integration.base_url}
              testOnOpen
              actions={
                <ActionDialog label="Edit" icon="edit" title={`Edit ${integration.name}`}>
                  {(close) => (
                    <DownloaderForm
                      api={api}
                      integration={integration}
                      refresh={refresh}
                      onSaved={close}
                    />
                  )}
                </ActionDialog>
              }
            >
              {(diagnostic) => (
                <>
                  {integration.kind === "foxytail" && (
                    <div className="actions">
                      <ActionDialog label="Usenet server" icon="server">
                        {(close) => (
                          <NativeDownloader
                            api={api}
                            id={integration.id}
                            run={run}
                            onSaved={close}
                          />
                        )}
                      </ActionDialog>
                      <ActionDialog label="Indexer access" icon="key">
                        {() => <DownloaderAccess api={api} id={integration.id} run={run} />}
                      </ActionDialog>
                    </div>
                  )}
                  {!integration.can_import && (
                    <p className="warning-text">
                      Completed downloads are not reachable from this server. Edit the folders.
                    </p>
                  )}
                  <div className="integration-fields">
                    <CategoryField
                      api={api}
                      integration={integration}
                      categories={
                        diagnostic &&
                        (diagnostic.provider === "sabnzbd" || diagnostic.provider === "foxytail")
                          ? diagnostic.categories
                          : []
                      }
                      run={run}
                      refresh={refresh}
                    />
                  </div>
                  {advanced && integration.download_path && (
                    <dl className="integration-facts">
                      <dt>Downloader folder</dt>
                      <dd>{integration.download_path.remote_root}</dd>
                      <dt>On this server</dt>
                      <dd>{integration.download_path.local_root}</dd>
                    </dl>
                  )}
                </>
              )}
            </IntegrationCard>
          ))}
        </ul>
      )}
    </section>
  );
}
