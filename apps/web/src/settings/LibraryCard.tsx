import { add_library_folder, delete_library_folder, update_library, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import {
  displayPath,
  folderCapacity,
  folderUsage,
  libraryItemsLabel,
  libraryRoots,
} from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import { DiskFields, useStorageDisks } from "./LibraryForm";
import { DeleteLibraryButton, LibraryOptions } from "./LibraryControls";
import { StableLabel } from "../StableLabel";
import { SectionSpinner } from "../Spinner";

function AddDisk({
  api,
  library,
  refresh,
  close,
}: {
  api: Api;
  library: Library;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const { disks, error } = useStorageDisks(api);
  if (error) return <p role="alert">{error}</p>;
  if (!disks) return <SectionSpinner label="Loading disks" />;
  return (
    <ActionForm
      label="Add disk"
      success="Folders created. Scanning…"
      onSaved={close}
      action={async (data) => {
        await add_library_folder(
          api,
          { id: library.id },
          { disk: String(data.get("disk")), folder: String(data.get("folder") ?? "") },
        );
        await refresh();
      }}
    >
      <div className="library-folder-row full-width">
        <DiskFields api={api} disks={disks} diskName="disk" folderName="folder" />
      </div>
    </ActionForm>
  );
}

export function LibraryCard({
  api,
  library,
  sections,
  scanning,
  refresh,
  run,
  scan,
  openMetadata,
  openSchedule,
}: {
  api: Api;
  library: Library;
  sections: Library[];
  scanning: boolean;
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  scan: () => void;
  openMetadata: () => void;
  openSchedule: () => void;
}) {
  const roots = libraryRoots(sections);
  const confirm = useConfirm();
  return (
    <li className="library-card" data-unavailable={!library.available || undefined}>
      <header className="library-card-header">
        <div className="library-card-title">
          <h3>{library.name}</h3>
          <p>
            {libraryItemsLabel(sections)}
            {!library.available && <span className="warning-text"> · Offline</span>}
          </p>
        </div>
        <div className="library-card-actions">
          <button className="button-with-icon" disabled={scanning} onClick={scan}>
            <Icon name="refresh" />
            <StableLabel value={scanning ? "Scanning…" : "Scan"} options={["Scan", "Scanning…"]} />
          </button>
          <ActionDialog label="Rename" title="Rename library" icon="edit" iconOnly>
            {(close) => (
              <ActionForm
                label="Rename"
                success="Renamed"
                onSaved={close}
                action={async (data) => {
                  await update_library(api, { id: library.id }, { name: String(data.get("name")) });
                  await refresh();
                }}
              >
                <label className="full-width">
                  Name
                  <input name="name" required maxLength={120} defaultValue={library.name} />
                </label>
              </ActionForm>
            )}
          </ActionDialog>
          <DeleteLibraryButton api={api} library={library} refresh={refresh} run={run} />
        </div>
      </header>
      <ul className="library-folders">
        {roots.map((root) => {
          const usage = folderUsage(root.folder);
          return (
            <li key={root.path} data-offline={!root.folder.available || undefined}>
              <code className="library-folder-path">{displayPath(root.path)}</code>
              <span className="library-folder-capacity">
                {usage !== null && (
                  <meter min={0} max={1} low={0.8} high={0.92} optimum={0} value={usage} />
                )}
                <span>{folderCapacity(root.folder)}</span>
              </span>
              {roots.length > 1 && (
                <button
                  className="icon-button"
                  aria-label={`Remove ${displayPath(root.path)}`}
                  onClick={() =>
                    void run(async () => {
                      if (
                        !(await confirm(
                          `${library.name} will no longer include the titles on ${displayPath(root.path)}. Files on disk stay.`,
                          "Remove disk",
                        ))
                      )
                        return;
                      await delete_library_folder(api, {
                        id: library.id,
                        folderId: root.folder.id,
                      });
                      await refresh();
                    })
                  }
                >
                  <Icon name="close" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <footer className="library-card-footer">
        <ActionDialog label="Add disk" icon="plus" steady="compact">
          {(close) => <AddDisk api={api} library={library} refresh={refresh} close={close} />}
        </ActionDialog>
        <LibraryOptions openMetadata={openMetadata} openSchedule={openSchedule} />
      </footer>
    </li>
  );
}
