import { useEffect, useState } from "react";
import { storage_disks, type Api } from "@foxytail/sdk";
import type { Identity, StorageDisk } from "@foxytail/contracts";
import { diskLabel, libraryKindLabels, libraryKinds } from "@foxytail/features";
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

export function useStorageDisks(api: Api) {
  const [disks, setDisks] = useState<StorageDisk[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    storage_disks(api).then(
      (found) => active && setDisks(found),
      () => active && setError("Disks could not be read. Check the server and try again."),
    );
    return () => {
      active = false;
    };
  }, [api]);
  return { disks, error };
}

export function DiskFields({
  disks,
  diskName,
  folderName,
  defaultDisk,
}: {
  disks: StorageDisk[];
  diskName: string;
  folderName: string;
  defaultDisk?: string;
}) {
  return (
    <>
      <select
        name={diskName}
        required
        aria-label="Disk"
        defaultValue={defaultDisk ?? disks[0]?.path ?? ""}
      >
        {disks.map((disk) => (
          <option key={disk.path} value={disk.path}>
            {diskLabel(disk)}
          </option>
        ))}
      </select>
      <input
        name={folderName}
        maxLength={1024}
        spellCheck={false}
        placeholder="Folder on disk"
        aria-label="Folder on disk"
      />
    </>
  );
}

export function LibraryForm({ api, onSaved }: { api: Api; onSaved: () => Promise<void> }) {
  const { disks, error } = useStorageDisks(api);
  const [rows, setRows] = useState([0]);
  const [next, setNext] = useState(1);
  if (error) return <p role="alert">{error}</p>;
  if (!disks) return null;
  if (!disks.length) return <p role="alert">No disks found in the server's media folders.</p>;
  return (
    <ActionForm
      label="Add library"
      success="Library added. Scanning…"
      action={async (data) => {
        await api.request("/api/v1/libraries/standard", "POST", {
          name: data.get("name"),
          roots: rows.map((row) => ({
            disk: data.get(`disk-${row}`),
            folder: data.get(`folder-${row}`) ?? "",
          })),
        });
        await onSaved();
      }}
    >
      <label className="full-width">
        Name
        <input name="name" required maxLength={120} defaultValue="Media" />
      </label>
      <fieldset className="library-folder-rows full-width">
        <legend>Disks</legend>
        {rows.map((row, index) => (
          <div key={row} className="library-folder-row">
            <DiskFields
              disks={disks}
              diskName={`disk-${row}`}
              folderName={`folder-${row}`}
              defaultDisk={disks[index % disks.length]?.path}
            />
            {rows.length > 1 && (
              <button
                type="button"
                className="icon-button"
                aria-label="Remove disk"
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
          disabled={rows.length >= Math.min(16, disks.length)}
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
