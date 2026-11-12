import type { Api } from "@foxytail/sdk";
import type { DecisionProfile, Library } from "@foxytail/contracts";
import {
  displayPath,
  folderCapacity,
  folderUsage,
  libraryRoots,
  sectionLabels,
} from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { DiskFields, useStorageDisks } from "./LibraryForm";
import { DeleteLibraryButton, LibraryOptions } from "./LibraryControls";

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
  if (!disks) return null;
  return (
    <ActionForm
      label="Add disk"
      success="Folders created. Scanning…"
      onSaved={close}
      action={async (data) => {
        await api.request(`/api/v1/libraries/${library.id}/roots`, "POST", {
          disk: data.get("disk"),
          folder: data.get("folder") ?? "",
        });
        await refresh();
      }}
    >
      <div className="library-folder-row full-width">
        <DiskFields disks={disks} diskName="disk" folderName="folder" />
      </div>
    </ActionForm>
  );
}

export function StandardLibraryCard({
  api,
  library,
  sections,
  decisionProfiles,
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
  decisionProfiles: DecisionProfile[];
  scanning: boolean;
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  scan: () => void;
  openMetadata: () => void;
  openSchedule: () => void;
}) {
  const roots = libraryRoots(sections);
  const count = sections.reduce((total, entry) => total + entry.count, 0);
  return (
    <li className="library-card" data-unavailable={!library.available || undefined}>
      <header className="library-card-header">
        <div className="library-card-title">
          <h3>{library.name}</h3>
          <p>
            {`${count} ${count === 1 ? "item" : "items"}`}
            {!library.available && <span className="warning-text"> · Offline</span>}
          </p>
        </div>
        <div className="library-card-actions">
          <button className="button-with-icon" disabled={scanning} onClick={scan}>
            <Icon name="refresh" />
            {scanning ? "Scanning…" : "Scan"}
          </button>
          <ActionDialog label="Rename" icon="edit">
            {(close) => (
              <ActionForm
                label="Rename library"
                success="Renamed."
                onSaved={close}
                action={async (data) => {
                  await api.request(`/api/v1/libraries/${library.id}`, "PATCH", {
                    name: data.get("name"),
                  });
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
      <ul className="library-folders library-roots">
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
                      await api.request(
                        `/api/v1/libraries/${library.id}/folders/${root.folder.id}`,
                        "DELETE",
                      );
                      await refresh();
                    })
                  }
                >
                  <Icon name="close" />
                </button>
              )}
              <span className="library-sections">
                {root.sections.map((folder) => (
                  <span key={folder.id} className="library-section">
                    {folder.section && sectionLabels[folder.section]}
                  </span>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      <footer className="library-card-footer">
        <ActionDialog label="Add disk" icon="plus">
          {(close) => <AddDisk api={api} library={library} refresh={refresh} close={close} />}
        </ActionDialog>
        <label className="library-toggle">
          <input
            type="checkbox"
            checked={library.managed}
            onChange={(event) =>
              void run(async () => {
                await api.request(`/api/v1/libraries/${library.id}`, "PATCH", {
                  managed: event.target.checked,
                });
                await refresh();
              })
            }
          />
          Download target
        </label>
        <LibraryOptions
          api={api}
          library={library}
          decisionProfiles={decisionProfiles}
          refresh={refresh}
          run={run}
          openMetadata={openMetadata}
          openSchedule={openSchedule}
        />
      </footer>
    </li>
  );
}
