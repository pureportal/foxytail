import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  metadata_inspect,
  metadata_history,
  metadata_restore,
  catalog_edit_item,
  metadata_reset_override,
  type Api,
} from "@foxytail/sdk";
import type { Item, ArtworkKind, ArtworkRef, components } from "@foxytail/contracts";
import {
  metadataChanged,
  metadataDraft,
  metadataFields,
  metadataPatch,
  metadataSourceLabel,
  type MetadataDraft,
} from "@foxytail/features";
import { Modal } from "./Modal";
import { Spinner } from "./Spinner";
import { TabIndicator } from "./TabIndicator";
import { ArtworkImage } from "./ArtworkImage";
import { MetadataProvider } from "./MetadataProvider";
import { ArtworkEditor } from "./ArtworkEditor";
import { FieldControl, FieldFrame } from "./metadata/MetadataFields";
import "./metadata-editor.css";

type Record = components["schemas"]["MetadataRecord"];
type History = components["schemas"]["MetadataHistory"];
type Tab = "details" | "artwork" | "provider" | "history";

const kindLabels: { [kind: string]: string } = {
  movie: "Movie",
  series: "Episode",
  anime: "Anime episode",
  music: "Track",
  book: "Book",
};

export function MetadataEditor({
  api,
  item,
  run,
  onClose,
  onArtworkChange,
  onSaved,
  artwork,
  links,
  error,
}: {
  api: Api;
  item: Item;
  run: (work: () => Promise<void>) => Promise<void>;
  onClose: () => void;
  onArtworkChange: (artwork: ArtworkRef | null) => Promise<void>;
  onSaved?: () => Promise<void>;
  artwork?: { kind: ArtworkKind; id: string };
  links?: ReactNode;
  error: string;
}) {
  const [record, setRecord] = useState<Record | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [draft, setDraft] = useState<MetadataDraft | null>(null);
  const [locks, setLocks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [tab, setTab] = useState<Tab>("details");
  const [preview, setPreview] = useState<ArtworkRef | null>(item.artwork ?? null);
  const titleInput = useRef<HTMLInputElement>(null);
  const fields = useMemo(
    () => metadataFields(item.kind, record?.metadata ?? item.metadata),
    [item.kind, item.metadata, record],
  );
  const baseline = useMemo(() => (record ? metadataDraft(record, fields) : null), [record, fields]);
  const changed = Boolean(
    record &&
    draft &&
    baseline &&
    (metadataChanged(draft, baseline) ||
      JSON.stringify([...locks].sort()) !== JSON.stringify([...record.locked_fields].sort())),
  );
  const load = async () => {
    const [record, history] = await Promise.all([
      metadata_inspect(api, { id: item.id }),
      metadata_history(api, { id: item.id }),
    ]);
    setRecord(record);
    setHistory(history);
    setDraft(metadataDraft(record, metadataFields(item.kind, record.metadata)));
    setLocks(record.locked_fields);
  };
  useEffect(() => {
    void run(load);
  }, [api, item.id, run]);
  const work = (task: () => Promise<void>) =>
    void run(async () => {
      setBusy(true);
      try {
        await task();
      } finally {
        setBusy(false);
      }
    });
  const save = () => {
    if (busy || !record || !draft) return;
    if (!draft.title.trim()) {
      titleInput.current?.focus();
      titleInput.current?.reportValidity();
      return;
    }
    work(async () => {
      await catalog_edit_item(
        api,
        { id: item.id },
        {
          title: draft.title.trim(),
          metadata: metadataPatch(record.metadata, fields, draft),
          locked_fields: locks,
        },
      );
      await load();
      await onSaved?.();
      setSaved(true);
    });
  };
  const update = (next: MetadataDraft) => {
    setDraft(next);
    setSaved(false);
  };
  const lock = (field: string, locked: boolean) => {
    setLocks((current) =>
      locked ? [...new Set([...current, field])] : current.filter((entry) => entry !== field),
    );
    setSaved(false);
  };
  const frame =
    (field: string, label: string, wide: boolean) => (id: string, children: ReactNode) => (
      <FieldFrame
        key={field}
        id={id}
        label={label}
        wide={wide}
        locked={locks.includes(field)}
        source={metadataSourceLabel(record?.provenance[field])}
        canReset={(record?.provenance[field] as { source?: string } | undefined)?.source === "user"}
        disabled={busy}
        onLock={(locked) => lock(field, locked)}
        onReset={() =>
          work(async () => {
            await metadata_reset_override(api, { id: item.id, field });
            await load();
          })
        }
      >
        {children}
      </FieldFrame>
    );
  const tabs: [Tab, string][] = [
    ["details", "Details"],
    ["artwork", "Artwork"],
    ...(item.protected ? [] : ([["provider", "Provider"]] as [Tab, string][])),
    ["history", "History"],
  ];
  return (
    <Modal
      className="metadata-editor"
      title="Edit metadata"
      closeLabel="Close metadata"
      onClose={onClose}
      busy={busy}
      dirty={changed}
    >
      <div className="metadata-editor-header">
        {preview && (
          <span className="metadata-editor-art" aria-hidden="true">
            <ArtworkImage api={api} artwork={preview} />
          </span>
        )}
        <div>
          <strong>{draft?.title || item.title}</strong>
          <span>{kindLabels[item.kind] ?? item.kind}</span>
        </div>
      </div>
      <nav className="view-tabs metadata-editor-tabs" aria-label="Metadata sections">
        <TabIndicator />
        {tabs.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-current={tab === value ? "page" : undefined}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
      {tab === "details" &&
        (!record || !draft ? (
          !error && <Spinner label="Loading metadata" />
        ) : (
          <form
            className="metadata-form"
            noValidate
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
                event.preventDefault();
                save();
              }
            }}
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <fieldset disabled={busy}>
              {frame(
                "title",
                "Title",
                true,
              )(
                "metadata-title",
                <input
                  id="metadata-title"
                  ref={titleInput}
                  required
                  maxLength={300}
                  value={draft.title}
                  onChange={(event) => update({ ...draft, title: event.target.value })}
                />,
              )}
              {fields.map((field) => (
                <FieldControl
                  key={field.key}
                  field={field}
                  value={draft.values[field.key] ?? ""}
                  disabled={busy}
                  frame={frame(
                    field.key,
                    field.label,
                    field.input === "textarea" || field.input === "list",
                  )}
                  onChange={(value) =>
                    update({ ...draft, values: { ...draft.values, [field.key]: value } })
                  }
                />
              ))}
            </fieldset>
            <div className="metadata-form-actions">
              {saved && !changed && <p role="status">Metadata saved.</p>}
              {changed && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDraft(baseline);
                    setLocks(record.locked_fields);
                  }}
                >
                  Revert
                </button>
              )}
              <button className="primary" disabled={busy}>
                {busy ? "Saving…" : "Save metadata"}
              </button>
            </div>
          </form>
        ))}
      {tab === "artwork" && (
        <ArtworkEditor
          api={api}
          kind={artwork?.kind ?? "item"}
          id={artwork?.id ?? item.id}
          title={item.title}
          run={run}
          square={item.kind === "music"}
          onChange={async (next) => {
            setPreview(next);
            await onArtworkChange(next);
          }}
        />
      )}
      {tab === "provider" && (
        <div className="metadata-provider-tab">
          {links}
          <MetadataProvider api={api} item={item} run={run} onRefresh={load} />
        </div>
      )}
      {tab === "history" && record && (
        <div className="metadata-history">
          <section aria-labelledby="metadata-sources">
            <h3 id="metadata-sources">Sources</h3>
            <table>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {[{ key: "title", label: "Title" }, ...fields].map((field) => {
                  const source = metadataSourceLabel(record.provenance[field.key]);
                  return source ? (
                    <tr key={field.key}>
                      <td>{field.label}</td>
                      <td>{source}</td>
                    </tr>
                  ) : null;
                })}
              </tbody>
            </table>
          </section>
          {history.length > 0 && (
            <section aria-labelledby="metadata-changes">
              <h3 id="metadata-changes">Changes</h3>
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
                        work(async () => {
                          await metadata_restore(api, { id: item.id, history_id: entry.id });
                          await load();
                          setTab("details");
                        })
                      }
                    >
                      Restore
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
