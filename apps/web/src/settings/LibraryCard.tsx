import type { Api } from "@foxytail/sdk";
import type { DecisionProfile, Identity, Library } from "@foxytail/contracts";
import {
  displayPath,
  folderCapacity,
  folderUsage,
  libraryKindLabels,
  libraryKindSummary,
  type LibraryKind,
} from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { FolderKindSelect } from "./LibraryForm";
import { DeleteLibraryButton, LibraryOptions } from "./LibraryControls";

export function LibraryCard({
  api,
  identity,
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
  identity: Identity;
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
  const update = (body: Record<string, unknown>) =>
    void run(async () => {
      await api.request(`/api/v1/libraries/${library.id}`, "PATCH", body);
      await refresh();
    });
  const folders = sections.flatMap((section) => section.folders);
  const count = sections.reduce((total, section) => total + section.count, 0);
  return (
    <li className="library-card" data-unavailable={!library.available || undefined}>
      <header className="library-card-header">
        <div className="library-card-title">
          <h3>{library.name}</h3>
          <p>
            {[
              libraryKindSummary({
                kinds: [...new Set(sections.flatMap((section) => section.kinds))],
              }),
              `${count} ${count === 1 ? "item" : "items"}`,
            ]
              .filter(Boolean)
              .join(" · ")}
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
      <ul className="library-folders">
        {folders.map((folder) => {
          const usage = folderUsage(folder);
          return (
            <li key={folder.id} data-offline={!folder.available || undefined}>
              <span className="library-folder-kind">
                {libraryKindLabels[folder.kind as LibraryKind] ?? folder.kind}
              </span>
              <code className="library-folder-path">{displayPath(folder.path)}</code>
              <span className="library-folder-capacity">
                {usage !== null && (
                  <meter min={0} max={1} low={0.8} high={0.92} optimum={0} value={usage} />
                )}
                <span>{folderCapacity(folder)}</span>
              </span>
              {folders.length > 1 && (
                <button
                  className="icon-button"
                  aria-label={`Remove ${folder.path}`}
                  onClick={() =>
                    void run(async () => {
                      await api.request(
                        `/api/v1/libraries/${library.id}/folders/${folder.id}`,
                        "DELETE",
                      );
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
        <ActionDialog label="Add folder" icon="plus">
          {(close) => (
            <ActionForm
              label="Add folder"
              success="Folder added. Scanning…"
              onSaved={close}
              action={async (data) => {
                await api.request(`/api/v1/libraries/${library.id}/folders`, "POST", {
                  path: data.get("path"),
                  kind: data.get("kind"),
                });
                await refresh();
              }}
            >
              <label className="full-width">
                Server folder
                <input name="path" required maxLength={4096} spellCheck={false} />
              </label>
              <label className="full-width">
                Type
                <FolderKindSelect
                  name="kind"
                  identity={identity}
                  defaultValue={library.folders[0]?.kind}
                />
              </label>
            </ActionForm>
          )}
        </ActionDialog>
        <label className="library-toggle">
          <input
            type="checkbox"
            checked={library.managed}
            onChange={(event) => update({ managed: event.target.checked })}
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
