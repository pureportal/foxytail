import { useEffect, useState } from "react";
import { allPages, isApprovalCancelled, list_disk_folders, type Api } from "@foxytail/sdk";
import { childFolder, parentFolder } from "@foxytail/features";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";

export function FolderField({ api, disk, name }: { api: Api; disk: string; name: string }) {
  const [folder, setFolder] = useState("");
  const [open, setOpen] = useState(false);
  const [folders, setFolders] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    setFolders(null);
    setError("");
    allPages((query) => list_disk_folders(api, { disk, path: folder, ...query })).then(
      (found) => active && setFolders(found),
      (failure: unknown) => {
        if (!active) return;
        if (isApprovalCancelled(failure)) setOpen(false);
        else setError("Folders could not be read.");
      },
    );
    return () => {
      active = false;
    };
  }, [api, disk, folder, open]);
  return (
    <div className="folder-field">
      <div className="folder-field-input">
        <input
          name={name}
          value={folder}
          onChange={(event) => setFolder(event.target.value)}
          maxLength={1024}
          spellCheck={false}
          placeholder="Folder on disk"
          aria-label="Folder on disk"
        />
        <button
          type="button"
          className="icon-button"
          aria-label="Browse folders"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name="folder" />
        </button>
      </div>
      {open && (
        <ul className="folder-picker" aria-label="Folders" aria-busy={!folders && !error}>
          {folder && (
            <li>
              <button type="button" onClick={() => setFolder(parentFolder(folder))}>
                <Icon name="arrowUp" />
                Up one level
              </button>
            </li>
          )}
          {!folders && !error && (
            <li className="folder-picker-empty">
              <Spinner label="Loading folders" />
            </li>
          )}
          {folders?.map((entry) => (
            <li key={entry}>
              <button type="button" onClick={() => setFolder(childFolder(folder, entry))}>
                <Icon name="folder" />
                {entry}
              </button>
            </li>
          ))}
          {folders?.length === 0 && <li className="folder-picker-empty">No subfolders</li>}
          {error && (
            <li role="alert" className="folder-picker-empty">
              {error}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
