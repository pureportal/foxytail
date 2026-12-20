import { useEffect, useRef, useState } from "react";
import { Modal } from "./Modal";
import { get_metadata_policy, update_metadata_policy, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import {
  chooseMetadataSource,
  metadataPolicyFields,
  metadataSourceAt,
  metadataPolicySourceLabels,
  metadataSourceRanks,
  type MetadataPolicy as Policy,
  type MetadataSource,
} from "@foxytail/features";

function SourceOrder({
  order,
  onChange,
}: {
  order: MetadataSource[];
  onChange: (order: MetadataSource[]) => void;
}) {
  return (
    <div className="row">
      {metadataSourceRanks.map((label, index) => (
        <label key={label}>
          {label}
          <select
            value={metadataSourceAt(order, index)}
            onChange={(event) =>
              onChange(chooseMetadataSource(order, index, event.target.value as MetadataSource))
            }
          >
            {Object.entries(metadataPolicySourceLabels).map(([value, name]) => (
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
    void get_metadata_policy(api, { id: library.id })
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
            void update_metadata_policy(api, { id: library.id }, policy)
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
                  {Object.entries(metadataPolicyFields).map(([value, label]) => (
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
                <legend>{metadataPolicyFields[field] ?? field}</legend>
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
