import { useEffect, useState, useSyncExternalStore } from "react";
import type { Playlist, SmartPlaylistRules } from "@foxytail/contracts";
import { newPlaylistRules, playlistRulesReady, type Playlists } from "@foxytail/features";
import { PlaylistRulesEditor } from "./PlaylistRulesEditor";
import { UpgradeButton } from "./plan/UpgradeButton";

export function PlaylistForm({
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
  const upgrade = smart && smartLocked;
  const dirty =
    name !== (selected?.name ?? "") ||
    smart !== (selected?.kind === "smart") ||
    (smart && JSON.stringify(rules) !== JSON.stringify(selected?.rules ?? newPlaylistRules()));
  useEffect(() => {
    if (smart && !smartLocked) void run(() => model.loadLibraries());
  }, [model, run, smart, smartLocked]);
  return (
    <form
      className="playlist-form"
      aria-label={selected ? "Edit playlist" : "Create playlist"}
      data-unsaved={dirty || undefined}
      aria-busy={state.busy}
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          if (!selected) await model.create(name, smart ? rules : undefined);
          else if (smart) await model.saveRules(name, rules);
          else await model.rename(name);
          close();
        });
      }}
    >
      <fieldset disabled={state.busy}>
        <label>
          Playlist name
          <input
            required
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {!selected && (
          <label>
            Type
            <select
              value={smart ? "smart" : "manual"}
              onChange={(event) => setSmart(event.target.value === "smart")}
            >
              <option value="manual">Manual</option>
              <option value="smart">Smart</option>
            </select>
          </label>
        )}
      </fieldset>
      {upgrade ? (
        <UpgradeButton className="primary" />
      ) : (
        <>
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
          <button
            className="primary"
            disabled={state.busy || !name.trim() || (smart && !playlistRulesReady(rules))}
          >
            {selected ? "Save playlist" : "Create playlist"}
          </button>
        </>
      )}
    </form>
  );
}
