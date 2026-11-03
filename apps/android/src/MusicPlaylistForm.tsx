import { useEffect, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import type { Playlist, SmartPlaylistRules } from "@foxytail/contracts";
import { newPlaylistRules, playlistRulesReady, type Playlists } from "@foxytail/features";
import { Button, Field, useStyles } from "./controls";
import { Choice } from "./Choice";
import { PlaylistRulesEditor } from "./PlaylistRulesEditor";

export function MusicPlaylistForm({
  model,
  run,
  selected,
  saved,
}: {
  model: Playlists;
  run: (work: () => Promise<void>) => Promise<void>;
  selected?: Playlist;
  saved?: () => void;
}) {
  const styles = useStyles();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [name, setName] = useState(selected?.name ?? "");
  const [smart, setSmart] = useState(selected?.kind === "smart");
  const [rules, setRules] = useState<SmartPlaylistRules>(selected?.rules ?? newPlaylistRules());
  useEffect(() => {
    if (smart) void run(() => model.loadLibraries());
  }, [model, run, smart]);
  return (
    <View style={styles.form}>
      <Field
        label="Playlist name"
        value={name}
        maxLength={120}
        editable={!state.busy}
        onChangeText={setName}
      />
      {!selected && (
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
      )}
      {smart && (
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
      <Button
        title={selected ? "Save playlist" : "Create playlist"}
        disabled={state.busy || !name.trim() || (smart && !playlistRulesReady(rules))}
        action={() =>
          void run(async () => {
            if (selected) await model.saveRules(name, rules);
            else await model.create(name, smart ? rules : undefined);
            setName("");
            saved?.();
          })
        }
      />
    </View>
  );
}
