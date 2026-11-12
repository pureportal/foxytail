import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Modal } from "./Modal";
import type { MusicEntityKind } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { MusicMetadata, musicMetadataFields, message } from "@foxytail/features";
import "./metadata-editor.css";
import "./music-metadata.css";
import { ArtworkEditor } from "./ArtworkEditor";
import type { ArtworkRef } from "@foxytail/contracts";

export function MusicMetadataEditor({
  api,
  kind,
  id,
  close,
  onChange,
  onArtworkChange,
}: {
  api: Api;
  kind: MusicEntityKind;
  id: string;
  close: () => void;
  onChange: () => Promise<void>;
  onArtworkChange: (artwork: ArtworkRef | null) => Promise<void>;
}) {
  const model = useMemo(() => new MusicMetadata(api, kind, id), [api, kind, id]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const run = async (work: () => Promise<unknown>) => {
    setError("");
    try {
      await work();
    } catch (error) {
      setError(message(error));
    }
  };
  useEffect(() => {
    void model.load().catch((error) => setError(message(error)));
    return () => {
      model.clear();
    };
  }, [model]);
  const busy = state.loading || state.saving;
  const changed = async (work: () => ReturnType<MusicMetadata["save"]>) => {
    if (await work()) {
      setDirty(false);
      setHistoryOpen(false);
      await onChange();
    }
  };
  return (
    <Modal
      title={kind === "artist" ? "Edit artist" : "Edit album"}
      onClose={close}
      busy={state.saving}
      dirty={dirty}
      className="metadata-editor music-metadata-editor"
    >
      <form
        onChange={() => setDirty(true)}
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => changed(() => model.save()));
        }}
      >
        {error && <p role="alert">{error}</p>}
        {state.record ? (
          musicMetadataFields[kind].map(({ key, label, required }) => (
            <div key={key} className="music-metadata-field">
              <div className="music-metadata-value">
                <label>
                  {label}
                  <input
                    type={key === "year" ? "number" : "text"}
                    required={required}
                    min={key === "year" ? 1 : undefined}
                    max={key === "year" ? 9999 : undefined}
                    step={key === "year" ? 1 : undefined}
                    maxLength={300}
                    disabled={busy}
                    aria-invalid={!!model.fieldError(key)}
                    aria-describedby={
                      model.fieldError(key) ? `music-${kind}-${key}-error` : undefined
                    }
                    value={state.draft[key] ?? ""}
                    onChange={(event) => model.set(key, event.target.value)}
                  />
                </label>
                {!!model.fieldError(key) && (
                  <p id={`music-${kind}-${key}-error`} role="alert">
                    {model.fieldError(key)}
                  </p>
                )}
              </div>
              {state.custom.includes(key) && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Use source ${label.toLowerCase()}`}
                  onClick={() => model.reset(key)}
                >
                  Use source
                </button>
              )}
            </div>
          ))
        ) : state.loading ? (
          <p role="status">Loading…</p>
        ) : (
          <button type="button" onClick={() => void run(() => model.load())}>
            Retry
          </button>
        )}
        {state.conflict && (
          <button type="button" disabled={busy} onClick={() => void run(() => model.load())}>
            Discard edits and reload
          </button>
        )}
        <div className="row">
          <button className="primary" type="submit" disabled={!model.ready()}>
            {state.saving ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            disabled={busy || state.historyLoading || !state.record}
            onClick={() => {
              setHistoryOpen(!historyOpen);
              if (!historyOpen) void run(() => model.history());
            }}
          >
            History
          </button>
        </div>
      </form>
      <ArtworkEditor
        api={api}
        kind={kind}
        id={id}
        title={state.draft[kind === "artist" ? "name" : "title"] ?? ""}
        run={run}
        square
        onChange={onArtworkChange}
      />
      {historyOpen && (
        <section aria-label="Edit history">
          {state.historyLoading ? (
            <p role="status">Loading…</p>
          ) : state.history.length ? (
            <ol className="music-metadata-history">
              {state.history.map((entry) => (
                <li key={entry.id}>
                  <time dateTime={entry.changed_at}>
                    {new Date(entry.changed_at).toLocaleString()}
                  </time>
                  <dl>
                    {musicMetadataFields[kind]
                      .filter(
                        ({ key }) => entry.previous.overrides[key] !== entry.next.overrides[key],
                      )
                      .map(({ key, label }) => (
                        <div key={key}>
                          <dt>{label}</dt>
                          <dd>
                            {String(entry.previous.fields[key] ?? "—")} →{" "}
                            {String(entry.next.fields[key] ?? "—")}
                          </dd>
                        </div>
                      ))}
                  </dl>
                  <button
                    type="button"
                    disabled={busy || state.conflict || model.dirty()}
                    aria-label={`Undo edit ${entry.id}`}
                    onClick={() => void run(() => changed(() => model.restore(entry.id)))}
                  >
                    Undo edit
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p>No edits</p>
          )}
          {state.historyCursor && (
            <button
              type="button"
              disabled={busy || state.historyLoading}
              onClick={() => void run(() => model.history(true))}
            >
              Older edits
            </button>
          )}
        </section>
      )}
    </Modal>
  );
}
