import { useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { libraryKindLabels, libraryKinds } from "@foxytail/features";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";

export function FolderKindSelect({
  name,
  identity,
  protectedLibrary,
  defaultValue = "movie",
}: {
  name: string;
  identity: Identity;
  protectedLibrary: boolean;
  defaultValue?: string;
}) {
  return (
    <select name={name} defaultValue={defaultValue} aria-label="Folder type">
      {libraryKinds
        .filter((kind) => kind !== "adult" || (identity.adult && protectedLibrary))
        .map((kind) => (
          <option key={kind} value={kind}>
            {libraryKindLabels[kind]}
          </option>
        ))}
    </select>
  );
}

export function LibraryForm({ api, onSaved }: { api: Api; onSaved: () => Promise<void> }) {
  const [rows, setRows] = useState([0]);
  const [next, setNext] = useState(1);
  return (
    <ActionForm
      label="Add library"
      success="Library added. Scanning…"
      action={async (data) => {
        await api.request("/api/v1/libraries/standard", "POST", {
          name: data.get("name"),
          roots: rows.map((row) => data.get(`path-${row}`)),
        });
        await onSaved();
      }}
    >
      <label className="full-width">
        Name
        <input name="name" required maxLength={120} defaultValue="Media" />
      </label>
      <fieldset className="library-folder-rows full-width">
        <legend>Folders</legend>
        {rows.map((row) => (
          <div key={row} className="library-folder-row">
            <input
              name={`path-${row}`}
              required
              maxLength={4096}
              spellCheck={false}
              aria-label="Server folder"
            />
            {rows.length > 1 && (
              <button
                type="button"
                className="icon-button"
                aria-label="Remove folder"
                onClick={() => setRows(rows.filter((entry) => entry !== row))}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="button-with-icon"
          disabled={rows.length >= 16}
          onClick={() => {
            setRows([...rows, next]);
            setNext(next + 1);
          }}
        >
          <Icon name="plus" />
          Add disk
        </button>
      </fieldset>
    </ActionForm>
  );
}
