import { useEffect, useState, useSyncExternalStore } from "react";
import { Platform, ScrollView, View } from "react-native";
import type { Playlist, SmartPlaylistRules } from "@foxytail/contracts";
import { newPlaylistRules, playlistRulesReady, type Playlists } from "@foxytail/features";
import { ActionRow, Button, Field, focusInset } from "./controls";
import { Choice } from "./Choice";
import { PlaylistRulesEditor } from "./PlaylistRulesEditor";
import { ThemedModal } from "./ThemedModal";
import { UpgradeButton } from "./plan/UpgradeButton";

export function MusicPlaylistForm({
  model,
  run,
  smartLocked,
  selected,
  close,
}: {
  model: Playlists;
  run: (work: () => Promise<void>) => Promise<void>;
  smartLocked: boolean;
  selected?: Playlist;
  close: () => void;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [name, setName] = useState(selected?.name ?? "");
  const [smart, setSmart] = useState(selected?.kind === "smart");
  const [rules, setRules] = useState<SmartPlaylistRules>(selected?.rules ?? newPlaylistRules());
  useEffect(() => {
    if (smart && !smartLocked) void run(() => model.loadLibraries());
  }, [model, run, smart, smartLocked]);
  const upgrade = smart && smartLocked;
  const renaming = selected?.kind === "manual";
  const ready = !state.busy && Boolean(name.trim()) && (!smart || playlistRulesReady(rules));
  const save = () => {
    if (!ready) return;
    void run(async () => {
      if (!selected) await model.create(name, smart ? rules : undefined);
      else if (smart) await model.saveRules(name, rules);
      else await model.rename(name);
      close();
    });
  };
  return (
    <ThemedModal
      title={selected ? "Edit playlist" : "Create playlist"}
      steady={!renaming && "compact"}
      close={close}
      closeDisabled={state.busy}
    >
      <ScrollView
        style={[
          renaming ? { flexGrow: 0, flexShrink: 1 } : { flex: 1 },
          { marginHorizontal: -focusInset },
        ]}
        contentContainerStyle={{ gap: 12, paddingHorizontal: focusInset }}
        keyboardShouldPersistTaps="handled"
      >
        <Field
          label="Playlist name"
          autoFocus={!Platform.isTV && !smart}
          value={name}
          maxLength={120}
          editable={!state.busy}
          returnKeyType="done"
          onChangeText={setName}
          onSubmitEditing={smart ? undefined : save}
        />
        {!selected && (
          <View style={{ marginHorizontal: -4 }}>
            <Choice
              label="Type"
              options={[
                { id: "manual", label: "Manual" },
                { id: "smart", label: "Smart" },
              ]}
              value={smart ? "smart" : "manual"}
              change={(value) => setSmart(value === "smart")}
              disabled={state.busy}
            />
          </View>
        )}
        {smart && !upgrade && (
          <PlaylistRulesEditor
            value={rules}
            change={setRules}
            libraries={state.libraries}
            librariesLoaded={state.librariesLoaded}
            librariesLoading={state.librariesLoading}
            refreshLibraries={() => void run(() => model.loadLibraries())}
            disabled={state.busy}
          />
        )}
      </ScrollView>
      <ActionRow>
        {upgrade ? (
          <UpgradeButton />
        ) : (
          <Button primary title={selected ? "Save" : "Create"} disabled={!ready} action={save} />
        )}
        <Button title="Cancel" disabled={state.busy} action={close} />
      </ActionRow>
    </ThemedModal>
  );
}
