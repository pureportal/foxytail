import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ArtworkKind, ArtworkRef } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import {
  ArtworkSelection as Model,
  artworkEntityLabel,
  artworkGallerySource,
  artworkRefreshedLabel,
  artworkSearchKind,
  metadataLocalePattern,
  providerReferencePattern,
} from "@foxytail/features";
import { ArtworkPicker } from "./artwork/ArtworkPicker";
import { Icon } from "./Icon";
import { StableLabel } from "./StableLabel";
import { SectionSpinner } from "./Spinner";
import "./artwork-editor.css";

export function ArtworkEditor({
  api,
  kind,
  id,
  title,
  run,
  onChange,
  square = false,
}: {
  api: Api;
  kind: ArtworkKind;
  id: string;
  title: string;
  run: (work: () => Promise<void>) => Promise<void>;
  onChange: (artwork: ArtworkRef | null) => Promise<void>;
  square?: boolean;
}) {
  const model = useMemo(() => new Model(api, kind, id), [api, kind, id]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [mode, setMode] = useState<"local" | "provider" | "custom" | "none">("local");
  const [providerId, setProviderId] = useState("");
  const [entity, setEntity] = useState("");
  const [providerReference, setProviderReference] = useState("");
  const [locale, setLocale] = useState("en");
  const [query, setQuery] = useState(title);
  const disabled = state.loading || state.saving || state.searching || state.running;
  const scanning =
    state.saving &&
    !state.running &&
    ["queued", "running"].includes(state.selection?.scan?.state ?? "");
  const provider = state.selection?.providers.find((choice) => choice.integrationId === providerId);
  useEffect(() => {
    void run(async () => {
      await model.load();
      const selection = model.getSnapshot().selection;
      if (selection) await onChange(selection.artwork ?? null);
    });
    return () => model.clear();
  }, [model]);
  useEffect(() => {
    if (!state.selection) return;
    const source = state.selection;
    const choice =
      source.providers.find((provider) => provider.integrationId === source.integrationId) ??
      source.providers[0];
    setMode(source.mode);
    setProviderId(choice?.integrationId ?? "");
    const reference = source.reference ?? choice?.references[0];
    setEntity(reference?.entity ?? choice?.entities[0] ?? "");
    setProviderReference(reference?.id ?? "");
    setLocale(reference?.locale ?? "en");
  }, [state.selection]);
  const apply = (reference?: { entity: string; id: string; locale: string }) =>
    run(async () => {
      if (mode === "custom") return;
      const changed = await model.apply(
        mode === "provider"
          ? {
              mode,
              integrationId: providerId,
              reference: reference ?? { entity, id: providerReference, locale },
            }
          : { mode },
      );
      const selection = model.getSnapshot().selection;
      if (changed && selection) await onChange(selection.artwork ?? null);
    });
  return (
    <section
      className="artwork-editor"
      aria-label="Artwork"
      aria-busy={state.saving || state.running}
      data-unsaved={
        Boolean(
          state.selection &&
          (mode !== state.selection.mode ||
            (mode === "provider" &&
              (providerId !== state.selection.integrationId ||
                entity !== state.selection.reference?.entity ||
                providerReference !== state.selection.reference?.id ||
                locale !== state.selection.reference?.locale))),
        ) || undefined
      }
    >
      {state.selection && (
        <ArtworkPicker
          api={api}
          kind={kind}
          id={id}
          artwork={state.selection.artwork ?? null}
          source={artworkGallerySource(state.selection)}
          square={square}
          disabled={disabled}
          run={run}
          onChange={async (artwork) => {
            await model.load();
            await onChange(artwork);
          }}
        />
      )}
      {state.selection && (
        <div className="artwork-source">
          <label>
            Artwork source
            <select
              value={mode}
              disabled={disabled}
              onChange={(event) => {
                model.resetSearch();
                setMode(event.target.value as typeof mode);
              }}
            >
              <option value="local">Local</option>
              {mode === "custom" && <option value="custom">Chosen images</option>}
              {(state.selection.providers.length > 0 || mode === "provider") && (
                <option value="provider">Provider</option>
              )}
              <option value="none">None</option>
            </select>
          </label>
          {mode === "provider" ? (
            <>
              {state.selection.providers.length ? (
                <>
                  <label>
                    Artwork provider
                    <select
                      value={providerId}
                      disabled={disabled}
                      onChange={(event) => {
                        model.resetSearch();
                        setProviderId(event.target.value);
                        const choice = state.selection!.providers.find(
                          (provider) => provider.integrationId === event.target.value,
                        );
                        const reference = choice?.references[0];
                        setEntity(reference?.entity ?? choice?.entities[0] ?? "");
                        setProviderReference(reference?.id ?? "");
                        setLocale(reference?.locale ?? "en");
                      }}
                    >
                      {state.selection.providers.map((provider) => (
                        <option key={provider.integrationId} value={provider.integrationId}>
                          {provider.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {provider && (
                    <>
                      {provider.entities.length > 1 && (
                        <label>
                          Artwork entity
                          <select
                            value={entity}
                            disabled={disabled}
                            onChange={(event) => {
                              model.resetSearch();
                              setEntity(event.target.value);
                              setProviderReference(
                                provider.references.find(
                                  (reference) => reference.entity === event.target.value,
                                )?.id ?? "",
                              );
                            }}
                          >
                            {provider.entities.map((entity) => (
                              <option key={entity} value={entity}>
                                {artworkEntityLabel(entity)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          void run(() =>
                            model.search({
                              integrationId: providerId,
                              kind: artworkSearchKind(entity),
                              query,
                              locale,
                              page: 1,
                              entity,
                            }),
                          );
                        }}
                      >
                        <label>
                          Artwork title
                          <input
                            value={query}
                            required
                            minLength={1}
                            maxLength={200}
                            disabled={disabled}
                            onChange={(event) => {
                              model.resetSearch();
                              setQuery(event.target.value);
                            }}
                          />
                        </label>
                        {provider.provider === "tmdb" && (
                          <label>
                            Artwork language
                            <input
                              value={locale}
                              required
                              minLength={2}
                              maxLength={35}
                              pattern={metadataLocalePattern}
                              disabled={disabled}
                              onChange={(event) => {
                                model.resetSearch();
                                setLocale(event.target.value);
                              }}
                            />
                          </label>
                        )}
                        <button disabled={disabled}>Find artwork</button>
                      </form>
                      {provider.references.some(
                        (reference) =>
                          reference.entity === entity && reference.id === providerReference,
                      ) && (
                        <button disabled={disabled} onClick={() => void apply()}>
                          Use matched artwork
                        </button>
                      )}
                      {state.page && (
                        <ul className="rows">
                          {state.page.items.map((hit) => (
                            <li key={`${hit.reference.entity}:${hit.reference.id}`}>
                              <span>
                                {hit.title}
                                {hit.year ? ` (${hit.year})` : ""}
                                {hit.artist ? ` · ${hit.artist}` : ""}
                                {hit.disambiguation ? ` · ${hit.disambiguation}` : ""}
                              </span>
                              <button disabled={disabled} onClick={() => void apply(hit.reference)}>
                                Use artwork
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {state.page?.nextPage && (
                        <button
                          disabled={disabled}
                          onClick={() =>
                            void run(() =>
                              model.search({
                                integrationId: providerId,
                                kind: artworkSearchKind(entity),
                                query,
                                locale,
                                entity,
                                page: state.page!.nextPage!,
                              }),
                            )
                          }
                        >
                          More artwork results
                        </button>
                      )}
                      <details>
                        <summary>Provider ID</summary>
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            void apply();
                          }}
                        >
                          <label>
                            Artwork provider ID
                            <input
                              value={providerReference}
                              required
                              maxLength={36}
                              disabled={disabled}
                              pattern={providerReferencePattern(provider.provider)}
                              onChange={(event) => setProviderReference(event.target.value)}
                            />
                          </label>
                          <button disabled={disabled}>Use artwork</button>
                        </form>
                      </details>
                    </>
                  )}
                </>
              ) : (
                <p>Enable a provider in Settings to replace this artwork.</p>
              )}
            </>
          ) : mode === "custom" ? null : (
            <button disabled={disabled} onClick={() => void apply()}>
              {mode === "local" ? (
                <StableLabel
                  value={scanning ? "Scanning artwork…" : "Use local artwork"}
                  options={["Use local artwork", "Scanning artwork…"]}
                />
              ) : (
                "Hide artwork"
              )}
            </button>
          )}
          {state.selection.artwork && state.selection.refreshedAt && (
            <div className="artwork-refreshed">
              <span className="muted">{artworkRefreshedLabel(state.selection.refreshedAt)}</span>
              {state.selection.refreshes && (
                <button
                  type="button"
                  className="button-with-icon"
                  disabled={disabled}
                  onClick={() =>
                    void run(async () => {
                      if (await model.refresh()) {
                        const selection = model.getSnapshot().selection;
                        if (selection) await onChange(selection.artwork ?? null);
                      }
                    })
                  }
                >
                  <Icon name="refresh" />
                  <StableLabel
                    value={state.saving ? "Updating…" : "Update artwork"}
                    options={["Update artwork", "Updating…"]}
                  />
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {state.loading && !state.selection && <SectionSpinner label="Loading artwork" />}
      {state.running && (
        <button
          disabled={state.cancelling}
          onClick={() =>
            void run(async () => {
              const changed = await model.cancel();
              const selection = model.getSnapshot().selection;
              if (changed && selection) await onChange(selection.artwork ?? null);
            })
          }
        >
          <StableLabel
            value={state.cancelling ? "Cancelling…" : "Cancel artwork"}
            options={["Cancel artwork", "Cancelling…"]}
          />
        </button>
      )}
      {state.searching && (
        <button
          disabled={state.cancellingSearch}
          onClick={() => void run(() => model.cancelSearch())}
        >
          <StableLabel
            value={state.cancellingSearch ? "Cancelling…" : "Cancel artwork search"}
            options={["Cancel artwork search", "Cancelling…"]}
          />
        </button>
      )}
    </section>
  );
}
