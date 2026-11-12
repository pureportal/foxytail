import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { integrations_list, type Api } from "@foxytail/sdk";
import { MetadataRefresh } from "@foxytail/features";
import type { Item, components } from "@foxytail/contracts";

type Integration = components["schemas"]["Integration"];

function entity(provider: string, kind: string): string {
  if (provider === "musicbrainz") return "recording";
  if (provider === "anilist") return "media";
  return kind === "movie" ? "movie" : "tv";
}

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
      const integrations = (await integrations_list(api)).filter(
        (integration) =>
          integration.enabled &&
          ((integration.kind === "tmdb" && ["movie", "series", "anime"].includes(item.kind)) ||
            (integration.kind === "musicbrainz" && item.kind === "music") ||
            (integration.kind === "anilist" && item.kind === "anime")),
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
  const entityName = entity(integration.kind, item.kind);
  const idLabel =
    entityName === "recording" ? "Recording ID" : entityName === "movie" ? "Movie ID" : "Series ID";
  return (
    <section className="metadata-provider" aria-label="Metadata provider">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void run(async () => {
            if (
              await refresh.refresh({
                integration_id: integration.id,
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
            {idLabel}
            <input
              name="provider_id"
              key={selected}
              required
              maxLength={36}
              pattern={
                entityName === "recording"
                  ? "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
                  : "[1-9][0-9]{0,9}"
              }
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
              pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*"
            />
          </label>
          <button>{state.running ? "Refreshing…" : "Refresh metadata"}</button>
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
            {state.cancelling ? "Cancelling…" : "Cancel refresh"}
          </button>
        )}
      </form>
    </section>
  );
}
