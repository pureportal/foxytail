import { useCallback, useEffect, useState } from "react";
import { integrations_list, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { integrationUrl } from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { useAdvanced } from "./advanced";
import { IntegrationCard } from "./IntegrationCard";

function folders(data: FormData) {
  if (!data.has("remote_root")) return undefined;
  const remote = String(data.get("remote_root")).trim();
  const local = String(data.get("local_root") ?? "").trim();
  return remote || local ? { remote_root: remote, local_root: local } : null;
}

function SabnzbdForm({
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
  const showFolders = advanced || integration?.can_import === false;
  return (
    <ActionForm
      label={integration ? "Save SABnzbd" : "Connect SABnzbd"}
      success={integration ? "Saved." : "Connected."}
      onSaved={onSaved}
      action={async (data) => {
        const name = String(data.get("name") ?? integration?.name ?? "SABnzbd");
        const base_url = integrationUrl(String(data.get("url") ?? ""), "sabnzbd");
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
            kind: "sabnzbd",
            name,
            base_url,
            secret,
            options: download_path ? { download_path } : {},
          });
        await refresh();
      }}
    >
      <label>
        Address
        <input
          name="url"
          required
          maxLength={2048}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="http://192.168.1.10:8080"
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
            defaultValue={integration?.name ?? "SABnzbd"}
          />
        </label>
      )}
      {showFolders && (
        <>
          <label>
            SABnzbd completed folder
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
        <option value="">SABnzbd default</option>
        {choices.map((category) => (
          <option key={category} value={category}>
            {category}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SabnzbdSettings({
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
    setServices(integrations.filter((integration) => integration.kind === "sabnzbd"));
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
        <h2 className="settings-page-title">SABnzbd</h2>
        {advanced && Boolean(services?.length) && (
          <ActionDialog label="Add SABnzbd" icon="plus">
            {(close) => <SabnzbdForm api={api} refresh={refresh} onSaved={close} />}
          </ActionDialog>
        )}
      </div>
      {services?.length === 0 && <SabnzbdForm api={api} refresh={refresh} />}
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
                    <SabnzbdForm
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
                  {!integration.can_import && (
                    <p className="warning-text">
                      Completed downloads are not reachable from this server. Edit the folders.
                    </p>
                  )}
                  <div className="integration-fields">
                    <CategoryField
                      api={api}
                      integration={integration}
                      categories={diagnostic?.provider === "sabnzbd" ? diagnostic.categories : []}
                      run={run}
                      refresh={refresh}
                    />
                  </div>
                  {advanced && integration.download_path && (
                    <dl className="integration-facts">
                      <dt>SABnzbd folder</dt>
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
