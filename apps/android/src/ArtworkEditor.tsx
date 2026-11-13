import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, Keyboard, Modal, TextInput, View, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ArtworkKind, ArtworkRef } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { ArtworkSelection as Model, artworkRefreshedLabel, message } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import { Choice } from "./Choice";
import { ArtworkImages } from "./ArtworkImages";

type ArtworkTarget = {
  api: Api;
  kind: ArtworkKind;
  id: string;
  title: string;
  run: (work: () => Promise<void>) => Promise<void>;
  onChange: (artwork: ArtworkRef | null) => Promise<void>;
};

export function ArtworkEditor(target: ArtworkTarget) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button title="Artwork" action={() => setOpen(true)} />
      {open && <ArtworkDialog {...target} close={() => setOpen(false)} />}
    </>
  );
}

export function ArtworkDialog({
  api,
  kind,
  id,
  title,
  run: report,
  onChange,
  close,
}: ArtworkTarget & { close: () => void }) {
  const styles = useStyles();
  const { theme } = useTheme();
  const model = useMemo(() => new Model(api, kind, id), [api, kind, id]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [error, setError] = useState("");
  const run = (work: () => Promise<void>) =>
    report(async () => {
      setError("");
      try {
        await work();
      } catch (error) {
        setError(message(error));
      }
    });
  const [mode, setMode] = useState<"local" | "provider" | "custom" | "none">("local");
  const [providerId, setProviderId] = useState("");
  const [entity, setEntity] = useState("");
  const [referenceId, setReferenceId] = useState("");
  const [locale, setLocale] = useState("en");
  const [query, setQuery] = useState(title);
  const [manual, setManual] = useState(false);
  const disabled = state.loading || state.saving || state.searching || state.running;
  const scanning =
    state.saving &&
    !state.running &&
    ["queued", "running"].includes(state.selection?.scan?.state ?? "");
  const provider = state.selection?.providers.find(
    (choice) => choice.integration_id === providerId,
  );
  useEffect(() => {
    setError("");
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
      source.providers.find((provider) => provider.integration_id === source.integration_id) ??
      source.providers[0];
    const reference = source.reference ?? choice?.references[0];
    setMode(source.mode);
    setProviderId(choice?.integration_id ?? "");
    setEntity(reference?.entity ?? choice?.entities[0] ?? "");
    setReferenceId(reference?.id ?? "");
    setLocale(reference?.locale ?? "en");
  }, [state.selection]);
  const apply = (reference?: { entity: string; id: string; locale: string }) =>
    run(async () => {
      Keyboard.dismiss();
      if (mode === "custom") return;
      const changed = await model.apply(
        mode === "provider"
          ? {
              mode,
              integration_id: providerId,
              reference: reference ?? { entity, id: referenceId, locale },
            }
          : { mode },
      );
      const selection = model.getSnapshot().selection;
      if (changed && selection) await onChange(selection.artwork ?? null);
    });
  const search = (page = 1) =>
    run(() => {
      Keyboard.dismiss();
      return model.search({
        integration_id: providerId,
        kind:
          entity === "movie"
            ? "movie"
            : entity === "tv"
              ? "series"
              : entity === "media"
                ? "anime"
                : "music",
        query,
        locale,
        page,
        entity,
      });
    });
  return (
    <Modal visible onRequestClose={close} animationType="none">
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background, padding: 16 }}>
        <View collapsable={false} style={[styles.form, { paddingBottom: 16, flexShrink: 0 }]}>
          <Text accessibilityRole="header" style={styles.heading}>
            Artwork
          </Text>
          <Button title="Close artwork" action={close} />
          {!!error && (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={[styles.text, { color: theme.colors.danger }]}
            >
              {error}
            </Text>
          )}
        </View>
        <FlatList
          removeClippedSubviews={!Platform.isTV}
          style={{ flex: 1 }}
          data={state.page?.items ?? []}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(hit) => `${hit.provider}:${hit.reference.entity}:${hit.reference.id}`}
          initialNumToRender={10}
          windowSize={5}
          maxToRenderPerBatch={10}
          ListHeaderComponent={
            <View style={styles.form}>
              {state.loading && <Text style={styles.text}>Loading artwork…</Text>}
              {state.selection && (
                <>
                  <ArtworkImages
                    api={api}
                    kind={kind}
                    id={id}
                    selection={state.selection}
                    disabled={disabled}
                    run={run}
                    onChange={async (artwork) => {
                      await model.load();
                      await onChange(artwork);
                    }}
                  />
                  {state.selection.artwork && state.selection.refreshed_at && (
                    <View style={[styles.row, { gap: 8 }]}>
                      <Text style={styles.muted}>
                        {artworkRefreshedLabel(state.selection.refreshed_at)}
                      </Text>
                      {state.selection.refreshes && (
                        <Button
                          icon="refresh"
                          title={state.saving ? "Updating…" : "Update artwork"}
                          disabled={disabled}
                          action={() =>
                            void run(async () => {
                              if (await model.refresh()) {
                                const selection = model.getSnapshot().selection;
                                if (selection) await onChange(selection.artwork ?? null);
                              }
                            })
                          }
                        />
                      )}
                    </View>
                  )}
                  <Text style={styles.text}>Artwork source</Text>
                  <View style={styles.row}>
                    {(
                      [
                        ["local", "Local"],
                        ...(state.selection.providers.length || mode === "provider"
                          ? [["provider", "Provider"]]
                          : []),
                        ...(mode === "custom" ? [["custom", "Chosen images"]] : []),
                        ["none", "None"],
                      ] as [typeof mode, string][]
                    ).map(([value, label]) => (
                      <Button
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
                  </View>
                  {mode === "provider" ? (
                    <>
                      {state.selection.providers.length ? (
                        <>
                          <Choice
                            label="Artwork provider"
                            value={providerId}
                            disabled={disabled}
                            options={state.selection.providers.map((provider) => ({
                              id: provider.integration_id,
                              label: provider.name,
                            }))}
                            change={(value) => {
                              model.resetSearch();
                              setProviderId(value);
                              const choice = state.selection!.providers.find(
                                (provider) => provider.integration_id === value,
                              );
                              const reference = choice?.references[0];
                              setEntity(reference?.entity ?? choice?.entities[0] ?? "");
                              setReferenceId(reference?.id ?? "");
                              setLocale(reference?.locale ?? "en");
                            }}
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
                                    label: entity === "release" ? "Album edition" : "Release group",
                                  }))}
                                  change={(value) => {
                                    model.resetSearch();
                                    setEntity(value);
                                    setReferenceId(
                                      provider.references.find(
                                        (reference) => reference.entity === value,
                                      )?.id ?? "",
                                    );
                                  }}
                                />
                              )}
                              <Text style={styles.text}>Artwork title</Text>
                              <TextInput
                                accessibilityLabel="Artwork title"
                                style={styles.input}
                                value={query}
                                maxLength={200}
                                editable={!disabled}
                                onChangeText={(value) => {
                                  model.resetSearch();
                                  setQuery(value);
                                }}
                                onSubmitEditing={() => void search()}
                              />
                              {provider.provider === "tmdb" && (
                                <>
                                  <Text style={styles.text}>Artwork language</Text>
                                  <TextInput
                                    accessibilityLabel="Artwork language"
                                    style={styles.input}
                                    value={locale}
                                    maxLength={35}
                                    editable={!disabled}
                                    autoCapitalize="none"
                                    onChangeText={(value) => {
                                      model.resetSearch();
                                      setLocale(value);
                                    }}
                                  />
                                </>
                              )}
                              <Button
                                title="Find artwork"
                                disabled={disabled || !query.trim() || locale.length < 2}
                                action={() => void search()}
                              />
                              {provider.references.some(
                                (reference) =>
                                  reference.entity === entity && reference.id === referenceId,
                              ) && (
                                <Button
                                  title="Use matched artwork"
                                  disabled={disabled}
                                  action={() => void apply()}
                                />
                              )}
                              <Button
                                title="Provider ID"
                                selected={manual}
                                disabled={disabled}
                                action={() => setManual((value) => !value)}
                              />
                              {manual && (
                                <>
                                  <Text style={styles.text}>Artwork provider ID</Text>
                                  <TextInput
                                    accessibilityLabel="Artwork provider ID"
                                    style={styles.input}
                                    value={referenceId}
                                    maxLength={36}
                                    editable={!disabled}
                                    autoCapitalize="none"
                                    onChangeText={setReferenceId}
                                  />
                                  <Button
                                    title="Use artwork"
                                    disabled={disabled || !referenceId.trim() || locale.length < 2}
                                    action={() => void apply()}
                                  />
                                </>
                              )}
                            </>
                          )}
                        </>
                      ) : (
                        <Text style={styles.text}>Enable a provider to replace this artwork.</Text>
                      )}
                    </>
                  ) : mode === "custom" ? null : (
                    <Button
                      title={
                        mode === "local"
                          ? scanning
                            ? "Scanning artwork…"
                            : "Use local artwork"
                          : "Hide artwork"
                      }
                      disabled={disabled}
                      action={() => void apply()}
                    />
                  )}
                </>
              )}
              {state.running && (
                <Button
                  title={state.cancelling ? "Cancelling…" : "Cancel artwork"}
                  disabled={state.cancelling}
                  action={() =>
                    void run(async () => {
                      const changed = await model.cancel();
                      const selection = model.getSnapshot().selection;
                      if (changed && selection) await onChange(selection.artwork ?? null);
                    })
                  }
                />
              )}
              {state.searching && (
                <Button
                  title={state.cancellingSearch ? "Cancelling…" : "Cancel artwork search"}
                  disabled={state.cancellingSearch}
                  action={() => void run(() => model.cancelSearch())}
                />
              )}
            </View>
          }
          renderItem={({ item: hit }) => (
            <View style={styles.item}>
              <Text style={styles.text}>
                {hit.title}
                {hit.year ? ` (${hit.year})` : ""}
                {hit.artist ? ` · ${hit.artist}` : ""}
                {hit.disambiguation ? ` · ${hit.disambiguation}` : ""}
              </Text>
              <Button
                title="Use artwork"
                disabled={disabled}
                action={() => void apply(hit.reference)}
              />
            </View>
          )}
          ListFooterComponent={
            state.page?.next_page ? (
              <Button
                title="More artwork results"
                disabled={disabled}
                action={() => void search(state.page!.next_page!)}
              />
            ) : undefined
          }
        />
      </SafeAreaView>
    </Modal>
  );
}
