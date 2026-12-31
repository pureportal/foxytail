import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { allPages, list_integrations, type Api } from "@foxytail/sdk";
import {
  MetadataRefresh,
  metadataLocalePattern,
  metadataMatchEntity,
  metadataMatchProviders,
  metadataReferenceLabel,
  providerReferencePattern,
} from "@foxytail/features";
import type { Integration, Item } from "@foxytail/contracts";
import { StableLabel } from "./StableLabel";

export function MetadataProvider({
  api,
  item,
  run,
  onRefresh,
}: {
  api: Api;
  item: Item;
  run: (work: () => Promise<void>) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const [selected, setSelected] = useState("");
  const refresh = useMemo(() => new MetadataRefresh(api, item.id), [api, item.id]);
  const state = useSyncExternalStore(refresh.subscribe, refresh.getSnapshot);
  useEffect(() => () => refresh.clear(), [refresh]);
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      const integrations = metadataMatchProviders(
        await allPages((query) => list_integrations(api, query)),
        item.kind,
      );
      if (!disposed) {
        setIntegrations(integrations);
        setSelected(integrations[0]?.id ?? "");
      }
    });
    return () => {
      disposed = true;
    };
  }, [api, item.kind, run]);
  if (!integrations) return null;
  const integration = integrations.find((integration) => integration.id === selected);
  if (!integration)
    return (
      <p className="muted">Enable TMDB, MusicBrainz or AniList in Settings to match metadata.</p>
    );
  const entityName = metadataMatchEntity(integration.kind, item.kind);
  return (
    <section className="metadata-provider" aria-label="Metadata provider">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void run(async () => {
            if (
              await refresh.refresh({
                integrationId: integration.id,
                reference: {
                  entity: entityName,
                  id: String(data.get("provider_id")),
                  locale: String(data.get("locale")),
                },
              })
            )
              await onRefresh();
          });
        }}
      >
        <fieldset disabled={state.running || state.cancelling}>
          <label>
            Metadata provider
            <select value={selected} onChange={(event) => setSelected(event.target.value)}>
              {integrations.map((integration) => (
                <option key={integration.id} value={integration.id}>
                  {integration.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {metadataReferenceLabel(entityName)}
            <input
              name="provider_id"
              key={selected}
              required
              maxLength={36}
              pattern={providerReferencePattern(integration.kind)}
            />
          </label>
          <label>
            Language
            <input
              name="locale"
              defaultValue="en"
              required
              minLength={2}
              maxLength={35}
              pattern={metadataLocalePattern}
            />
          </label>
          <button>
            <StableLabel
              value={state.running ? "Refreshing…" : "Refresh metadata"}
              options={["Refresh metadata", "Refreshing…"]}
            />
          </button>
        </fieldset>
        {state.running && (
          <button
            type="button"
            disabled={state.cancelling}
            onClick={() => {
              void run(async () => {
                if (await refresh.cancel()) await onRefresh();
              });
            }}
          >
            <StableLabel
              value={state.cancelling ? "Cancelling…" : "Cancel refresh"}
              options={["Cancel refresh", "Cancelling…"]}
            />
          </button>
        )}
      </form>
    </section>
  );
}
