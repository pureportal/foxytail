import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { Disclosure } from "./Disclosure";
import { Spinner } from "./Spinner";
import {
  metadata_inspect,
  metadata_history,
  metadata_restore,
  catalog_edit_item,
  metadata_reset_override,
  type Api,
} from "@foxytail/sdk";
import type { Item, ArtworkRef, components } from "@foxytail/contracts";
import { MetadataProvider } from "./MetadataProvider";
import { ArtworkEditor } from "./ArtworkEditor";
import "./metadata-editor.css";

type Record = components["schemas"]["MetadataRecord"];
type History = components["schemas"]["MetadataHistory"];
const sourceNames: { [key: string]: string } = {
  file: "Filename",
  tags: "Embedded tags",
  nfo: "NFO",
  user: "Your edits",
  provider: "Provider",
};

export function MetadataEditor({
  api,
  item,
  run,
  onClose,
  onArtworkChange,
  error,
}: {
  api: Api;
  item: Item;
  run: (work: () => Promise<void>) => Promise<void>;
  onClose: () => void;
  onArtworkChange: (artwork: ArtworkRef | null) => Promise<void>;
  error: string;
}) {
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [record, setRecord] = useState<Record | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [busy, setBusy] = useState(false);
  const fields =
    item.kind === "music"
      ? [
          ["artist", "Artist"],
          ["album", "Album"],
          ["track", "Track"],
          ["disc", "Disc"],
        ]
      : [
          ["overview", "Overview"],
          ["year", "Year"],
        ];
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      const [record, history] = await Promise.all([
        metadata_inspect(api, { id: item.id }),
        metadata_history(api, { id: item.id }),
      ]);
      if (!disposed) {
        setRecord(record);
        setHistory(history);
      }
    });
    return () => {
      disposed = true;
    };
  }, [api, item.id, run]);
  const refresh = async () => {
    const [record, history] = await Promise.all([
      metadata_inspect(api, { id: item.id }),
      metadata_history(api, { id: item.id }),
    ]);
    setRecord(record);
    setHistory(history);
  };
  const resetOverride = (field: string) =>
    void run(async () => {
      setBusy(true);
      try {
        await metadata_reset_override(api, { id: item.id, field });
        await refresh();
      } finally {
        setBusy(false);
      }
    });
  return (
    <Modal
      className="metadata-editor"
      title="Edit metadata"
      closeLabel="Close metadata"
      onClose={onClose}
      busy={busy}
      dirty={dirty}
    >
      <p className="muted">{item.title}</p>
      {error && <p role="alert">{error}</p>}
      {!record && !error && <Spinner label="Loading metadata" />}
      {record && (
        <form
          onChange={() => {
            setDirty(true);
            setSaved(false);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            const data = new FormData(event.currentTarget);
            void run(async () => {
              setBusy(true);
              try {
                const metadata = { ...record.metadata };
                for (const [field] of fields) {
                  const value = String(data.get(field) ?? "").trim();
                  if (!value) delete metadata[field];
                  else metadata[field] = field === "year" ? Number(value) : value;
                }
                await catalog_edit_item(
                  api,
                  { id: item.id },
                  {
                    title: String(data.get("title")).trim(),
                    metadata,
                    locked_fields: data.getAll("locks").map(String),
                  },
                );
                await refresh();
                setDirty(false);
                setSaved(true);
              } finally {
                setBusy(false);
              }
            });
          }}
        >
          <fieldset disabled={busy} key={JSON.stringify(record)}>
            <label>
              Title
              <input name="title" required maxLength={300} defaultValue={record.title} />
            </label>
            {fields.map(([field, label]) => (
              <div key={field}>
                <label>
                  {label}
                  {field === "overview" ? (
                    <textarea
                      name={field}
                      maxLength={16000}
                      defaultValue={String(record.metadata[field] ?? "")}
                    />
                  ) : (
                    <input
                      name={field}
                      type={field === "year" ? "number" : "text"}
                      min={field === "year" ? 1 : undefined}
                      max={field === "year" ? 9999 : undefined}
                      maxLength={300}
                      defaultValue={String(record.metadata[field] ?? "")}
                    />
                  )}
                </label>
              </div>
            ))}
            <Disclosure>
              <div className="metadata-options">
                {[["title", "Title"], ...fields].map(([field, label]) => (
                  <div key={field}>
                    <label>
                      <input
                        type="checkbox"
                        name="locks"
                        value={field}
                        defaultChecked={record.locked_fields.includes(field)}
                      />
                      Lock {label.toLowerCase()}
                    </label>
                    {(record.provenance[field] as { source?: string } | undefined)?.source ===
                      "user" && (
                      <button type="button" onClick={() => resetOverride(field)}>
                        Use sources for {label}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </Disclosure>
            {record.locked_fields
              .filter((field) => field !== "title" && !fields.some(([key]) => key === field))
              .map((field) => (
                <input key={field} type="hidden" name="locks" value={field} />
              ))}
            <button className="primary">{busy ? "Saving…" : "Save metadata"}</button>
            {saved && <p role="status">Metadata saved.</p>}
          </fieldset>
        </form>
      )}
      {!item.protected && <MetadataProvider api={api} item={item} run={run} onRefresh={refresh} />}
      <ArtworkEditor
        api={api}
        kind="item"
        id={item.id}
        title={item.title}
        run={run}
        onChange={onArtworkChange}
      />
      {record && (
        <details>
          <summary>Sources</summary>
          <table>
            <thead>
              <tr>
                <th>Field</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {[["title", "Title"], ...fields].map(([field, label]) => {
                const provenance = record.provenance[field] as
                  | { source?: string; provider?: string }
                  | undefined;
                const source = provenance?.source;
                return source ? (
                  <tr key={field}>
                    <td>{label}</td>
                    <td>
                      {source === "provider"
                        ? ({ tmdb: "TMDB", musicbrainz: "MusicBrainz", anilist: "AniList" }[
                            provenance?.provider ?? ""
                          ] ?? "Provider")
                        : (sourceNames[source] ?? source)}
                    </td>
                  </tr>
                ) : null;
              })}
            </tbody>
          </table>
        </details>
      )}
      {history.length > 0 && (
        <details>
          <summary>History</summary>
          <ul className="rows">
            {history.map((entry) => (
              <li key={entry.id}>
                <span>{entry.previous.title}</span>
                <time dateTime={entry.changed_at}>
                  {new Date(entry.changed_at).toLocaleString()}
                </time>
                <button
                  disabled={busy}
                  aria-label={`Restore ${entry.previous.title}`}
                  onClick={() =>
                    void run(async () => {
                      setBusy(true);
                      try {
                        await metadata_restore(api, { id: item.id, history_id: entry.id });
                        await refresh();
                      } finally {
                        setBusy(false);
                      }
                    })
                  }
                >
                  Restore metadata
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Modal>
  );
}
