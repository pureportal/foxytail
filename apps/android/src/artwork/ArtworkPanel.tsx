import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Keyboard, View } from "react-native";
import type { ArtworkKind, ArtworkRef } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import {
  ArtworkSelection as Model,
  artworkEntityLabel,
  artworkRefreshedLabel,
  artworkSearchKind,
  metadataLocalePattern,
  patternMatches,
  providerReferencePattern,
} from "@foxytail/features";
import { Button, Chip, ChipRow, Field, Loading, useStyles } from "../controls";
import { Choice } from "../Choice";
import { Text } from "../ThemedText";
import { useDocumentPicking } from "../useDocumentPicking";
import { ArtworkImages } from "./ArtworkImages";

type Mode = "local" | "provider" | "custom" | "none";
type Reference = { entity: string; id: string; locale: string };

export function ArtworkPanel({
  api,
  kind,
  id,
  title,
  square,
  run,
  onChange,
}: {
  api: Api;
  kind: ArtworkKind;
  id: string;
  title: string;
  square: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  onChange: (artwork: ArtworkRef | null) => Promise<void>;
}) {
  const styles = useStyles();
  const model = useMemo(() => new Model(api, kind, id), [api, kind, id]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [mode, setMode] = useState<Mode>("local");
  const [providerId, setProviderId] = useState("");
  const [entity, setEntity] = useState("");
  const [referenceId, setReferenceId] = useState("");
  const [locale, setLocale] = useState("en");
  const [query, setQuery] = useState(title);
  const [manual, setManual] = useState(false);
  const uploads = useDocumentPicking();
  const disabled = state.loading || state.saving || state.searching || state.running;
  const scanning =
    state.saving &&
    !state.running &&
    ["queued", "running"].includes(state.selection?.scan?.state ?? "");
  const selection = state.selection;
  const provider = selection?.providers.find((choice) => choice.integrationId === providerId);
  const localeValid = locale.length >= 2 && patternMatches(metadataLocalePattern, locale);
  const publish = async (changed: boolean) => {
    const next = model.getSnapshot().selection;
    if (changed && next) await onChange(next.artwork ?? null);
  };
  useEffect(() => {
    void run(async () => {
      await model.load();
      await publish(true);
    });
    return () => model.clear();
  }, [model]);
  useEffect(() => {
    if (!selection) return;
    const choice =
      selection.providers.find((provider) => provider.integrationId === selection.integrationId) ??
      selection.providers[0];
    const reference = selection.reference ?? choice?.references[0];
    setMode(selection.mode);
    setProviderId(choice?.integrationId ?? "");
    setEntity(reference?.entity ?? choice?.entities[0] ?? "");
    setReferenceId(reference?.id ?? "");
    setLocale(reference?.locale ?? "en");
  }, [selection]);
  const apply = (reference?: Reference) =>
    run(async () => {
      Keyboard.dismiss();
      if (mode === "custom") return;
      await publish(
        await model.apply(
          mode === "provider"
            ? {
                mode,
                integrationId: providerId,
                reference: reference ?? { entity, id: referenceId.trim(), locale },
              }
            : { mode },
        ),
      );
    });
  const search = (page = 1) =>
    run(() => {
      Keyboard.dismiss();
      return model.search({
        integrationId: providerId,
        kind: artworkSearchKind(entity),
        query,
        locale,
        page,
        entity,
      });
    });
  const chooseProvider = (value: string) => {
    model.resetSearch();
    setProviderId(value);
    const choice = selection?.providers.find((provider) => provider.integrationId === value);
    const reference = choice?.references[0];
    setEntity(reference?.entity ?? choice?.entities[0] ?? "");
    setReferenceId(reference?.id ?? "");
    setLocale(reference?.locale ?? "en");
  };
  const modes: [Mode, string][] = selection
    ? [
        ["local", "Local"],
        ...(selection.providers.length || mode === "provider"
          ? ([["provider", "Provider"]] as [Mode, string][])
          : []),
        ...(selection.mode === "custom" ? ([["custom", "Chosen images"]] as [Mode, string][]) : []),
        ["none", "None"],
      ]
    : [];
  return (
    <View style={styles.form}>
      {state.loading && !selection && <Loading label="Loading artwork" />}
      {selection && (
        <>
          <ArtworkImages
            api={api}
            kind={kind}
            id={id}
            selection={selection}
            square={square}
            uploads={uploads}
            disabled={disabled}
            note={
              selection.artwork &&
              selection.refreshedAt && (
                <>
                  <Text style={styles.muted}>{artworkRefreshedLabel(selection.refreshedAt)}</Text>
                  {selection.refreshes && (
                    <View style={styles.row}>
                      <Button
                        icon="refresh"
                        title="Update artwork"
                        busy={state.saving}
                        disabled={disabled}
                        action={() => void run(async () => publish(await model.refresh()))}
                      />
                    </View>
                  )}
                </>
              )
            }
            run={run}
            onChange={async (artwork) => {
              await model.load();
              await onChange(artwork);
            }}
          />
          <Text style={styles.label}>Artwork source</Text>
          <ChipRow>
            {modes.map(([value, label]) => (
              <Chip
                key={value}
                title={label}
                label={`Artwork source: ${label}`}
                selected={mode === value}
                disabled={disabled}
                action={() => {
                  model.resetSearch();
                  setMode(value);
                }}
              />
            ))}
          </ChipRow>
          {mode === "provider" &&
            (selection.providers.length ? (
              <>
                <Choice
                  label="Artwork provider"
                  value={providerId}
                  disabled={disabled}
                  options={selection.providers.map((provider) => ({
                    id: provider.integrationId,
                    label: provider.name,
                  }))}
                  change={chooseProvider}
                />
                {provider && (
                  <>
                    {provider.entities.length > 1 && (
                      <Choice
                        label="Artwork entity"
                        value={entity}
                        disabled={disabled}
                        options={provider.entities.map((entity) => ({
                          id: entity,
                          label: artworkEntityLabel(entity),
                        }))}
                        change={(value) => {
                          model.resetSearch();
                          setEntity(value);
                          setReferenceId(
                            provider.references.find((reference) => reference.entity === value)
                              ?.id ?? "",
                          );
                        }}
                      />
                    )}
                    <Field
                      label="Artwork title"
                      value={query}
                      maxLength={200}
                      editable={!disabled}
                      returnKeyType="search"
                      onChangeText={(value) => {
                        model.resetSearch();
                        setQuery(value);
                      }}
                      onSubmitEditing={() => {
                        if (query.trim() && localeValid) void search();
                      }}
                    />
                    {provider.provider === "tmdb" && (
                      <Field
                        label="Artwork language"
                        value={locale}
                        maxLength={35}
                        editable={!disabled}
                        autoCapitalize="none"
                        autoCorrect={false}
                        onChangeText={(value) => {
                          model.resetSearch();
                          setLocale(value);
                        }}
                      />
                    )}
                    <View style={styles.row}>
                      <Button
                        icon="search"
                        title="Find artwork"
                        disabled={disabled || !query.trim() || !localeValid}
                        action={() => void search()}
                      />
                      <Button
                        title="Provider ID"
                        selected={manual}
                        disabled={disabled}
                        action={() => setManual((value) => !value)}
                      />
                      <Button
                        title="Use matched artwork"
                        hidden={
                          !provider.references.some(
                            (reference) =>
                              reference.entity === entity && reference.id === referenceId,
                          )
                        }
                        disabled={disabled}
                        action={() => void apply()}
                      />
                    </View>
                    {manual && (
                      <>
                        <Field
                          label="Artwork provider ID"
                          value={referenceId}
                          maxLength={36}
                          editable={!disabled}
                          autoCapitalize="none"
                          autoCorrect={false}
                          keyboardType={
                            provider.provider === "musicbrainz" ? "default" : "number-pad"
                          }
                          onChangeText={setReferenceId}
                        />
                        <Button
                          title="Use artwork"
                          disabled={
                            disabled ||
                            !localeValid ||
                            !patternMatches(
                              providerReferencePattern(provider.provider),
                              referenceId.trim(),
                            )
                          }
                          action={() => void apply()}
                        />
                      </>
                    )}
                    {state.page?.items.map((hit) => (
                      <View
                        key={`${hit.provider}:${hit.reference.entity}:${hit.reference.id}`}
                        style={styles.item}
                      >
                        <Text style={styles.text}>
                          {hit.title}
                          {hit.year ? ` (${hit.year})` : ""}
                          {hit.artist ? ` · ${hit.artist}` : ""}
                          {hit.disambiguation ? ` · ${hit.disambiguation}` : ""}
                        </Text>
                        <Button
                          title="Use artwork"
                          label={`Use artwork from ${hit.title}`}
                          disabled={disabled}
                          action={() => void apply(hit.reference)}
                        />
                      </View>
                    ))}
                    {state.page?.nextPage && (
                      <Button
                        title="More artwork results"
                        disabled={disabled}
                        action={() => void search(state.page!.nextPage!)}
                      />
                    )}
                  </>
                )}
              </>
            ) : (
              <Text style={styles.text}>
                Enable a provider in Settings to replace this artwork.
              </Text>
            ))}
          {(mode === "local" || mode === "none") && (
            <Button
              title={mode === "local" ? "Use local artwork" : "Hide artwork"}
              busy={scanning}
              disabled={disabled}
              action={() => void apply()}
            />
          )}
        </>
      )}
      {state.running && (
        <Button
          title="Cancel artwork"
          busy={state.cancelling}
          action={() => void run(async () => publish(await model.cancel()))}
        />
      )}
      {state.searching && (
        <Button
          title="Cancel artwork search"
          busy={state.cancellingSearch}
          action={() => void run(() => model.cancelSearch())}
        />
      )}
    </View>
  );
}
