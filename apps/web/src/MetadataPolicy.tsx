import { useEffect, useRef, useState } from "react";
import { Modal } from "./Modal";
import { metadata_policy, metadata_set_policy, type Api } from "@foxytail/sdk";
import type { Library, components } from "@foxytail/contracts";

type Policy = components["schemas"]["Policy"];
type Source = components["schemas"]["Source"];
const names: { [source: string]: string } = {
  provider: "Provider",
  tags: "Embedded tags",
  nfo: "NFO",
};
const fields: { [field: string]: string } = {
  title: "Title",
  overview: "Overview",
  year: "Year",
  genres: "Genres",
  artist: "Artist",
  album: "Album",
  track: "Track",
  disc: "Disc",
};

function SourceOrder({
  order,
  onChange,
}: {
  order: Source[];
  onChange: (order: Source[]) => void;
}) {
  return (
    <div className="row">
      {["First choice", "Second choice", "Third choice"].map((label, index) => (
        <label key={label}>
          {label}
          <select
            value={order[3 - index]}
            onChange={(event) => {
              const next = [...order];
              const selected = event.target.value as Source;
              const previous = next.indexOf(selected);
              [next[previous], next[3 - index]] = [next[3 - index], next[previous]];
              onChange(next);
            }}
          >
            {Object.entries(names).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

export function MetadataPolicy({
  api,
  library,
  onClose,
}: {
  api: Api;
  library: Library;
  onClose: () => void;
}) {
  const original = useRef("");
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [field, setField] = useState("title");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false;
    void metadata_policy(api, { id: library.id })
      .then((policy) => {
        if (!disposed) {
          original.current = JSON.stringify(policy);
          setPolicy(policy);
        }
      })
      .catch(() => {
        if (!disposed) setError("Could not load metadata sources. Close and reopen this window.");
      });
    return () => {
      disposed = true;
    };
  }, [api, library.id]);
  return (
    <Modal
      title="Metadata sources"
      closeLabel="Close metadata sources"
      onClose={onClose}
      busy={busy}
      dirty={policy !== null && original.current !== JSON.stringify(policy)}
    >
      <p className="muted">{library.name}</p>
      {error && <p role="alert">{error}</p>}
      {policy && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            void metadata_set_policy(api, { id: library.id }, policy)
              .then(onClose)
              .catch(() => setError("Could not save metadata sources. Try again."))
              .finally(() => setBusy(false));
          }}
        >
          <fieldset disabled={busy}>
            <legend>Default</legend>
            <SourceOrder
              order={policy.order}
              onChange={(order) => setPolicy({ ...policy, order })}
            />
          </fieldset>
          <fieldset disabled={busy}>
            <legend>Fields</legend>
            <div className="row">
              <label>
                Field
                <select value={field} onChange={(event) => setField(event.target.value)}>
                  {Object.entries(fields).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={Boolean(policy.fields[field])}
                onClick={() =>
                  setPolicy({ ...policy, fields: { ...policy.fields, [field]: [...policy.order] } })
                }
              >
                Add field
              </button>
            </div>
            {Object.entries(policy.fields).map(([field, order]) => (
              <fieldset key={field}>
                <legend>{fields[field] ?? field}</legend>
                <SourceOrder
                  order={order}
                  onChange={(order) =>
                    setPolicy({ ...policy, fields: { ...policy.fields, [field]: order } })
                  }
                />
                <button
                  type="button"
                  onClick={() => {
                    const fields = { ...policy.fields };
                    delete fields[field];
                    setPolicy({ ...policy, fields });
                  }}
                >
                  Remove field
                </button>
              </fieldset>
            ))}
          </fieldset>
          <button className="primary" disabled={busy}>
            {busy ? "Saving…" : "Save metadata sources"}
          </button>
        </form>
      )}
    </Modal>
  );
}
