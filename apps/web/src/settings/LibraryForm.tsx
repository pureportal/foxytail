import { useEffect, useState } from "react";
import { allPages, create_library, list_disks, type Api } from "@foxytail/sdk";
import type { StorageDisk } from "@foxytail/contracts";
import { diskLabel } from "@foxytail/features";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { FolderField } from "./FolderField";
import { SectionSpinner } from "../Spinner";

export function useStorageDisks(api: Api) {
  const [disks, setDisks] = useState<StorageDisk[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    allPages((query) => list_disks(api, query)).then(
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
  api,
  disks,
  diskName,
  folderName,
  defaultDisk,
}: {
  api: Api;
  disks: StorageDisk[];
  diskName: string;
  folderName: string;
  defaultDisk?: string;
}) {
  const [disk, setDisk] = useState(defaultDisk ?? disks[0]?.path ?? "");
  return (
    <>
      <select
        name={diskName}
        required
        aria-label="Disk"
        value={disk}
        onChange={(event) => setDisk(event.target.value)}
      >
        {disks.map((entry) => (
          <option key={entry.path} value={entry.path}>
            {diskLabel(entry)}
          </option>
        ))}
      </select>
      <FolderField api={api} disk={disk} name={folderName} />
    </>
  );
}

export function LibraryForm({ api, onSaved }: { api: Api; onSaved: () => Promise<void> }) {
  const { disks, error } = useStorageDisks(api);
  const [rows, setRows] = useState([0]);
  const [next, setNext] = useState(1);
  if (error) return <p role="alert">{error}</p>;
  if (!disks) return <SectionSpinner label="Loading disks" />;
  if (!disks.length) return <p role="alert">No disks found in the server's media folders.</p>;
  return (
    <ActionForm
      label="Add library"
      success="Library added. Scanning…"
      action={async (data) => {
        await create_library(api, {
          name: String(data.get("name")),
          roots: rows.map((row) => ({
            disk: String(data.get(`disk-${row}`)),
            folder: String(data.get(`folder-${row}`) ?? ""),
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
              api={api}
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
