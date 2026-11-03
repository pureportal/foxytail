import type { Api } from "@foxytail/sdk";
import type { DecisionProfile, Identity, Library } from "@foxytail/contracts";
import {
  displayPath,
  folderCapacity,
  folderUsage,
  holdsAnyKind,
  libraryKindLabels,
  libraryKindSummary,
  type LibraryKind,
} from "@foxytail/features";
import { ActionDialog } from "../ActionDialog";
import { ActionForm } from "../ActionForm";
import { Icon } from "../Icon";
import { FolderKindSelect } from "./LibraryForm";
import { Advanced, useAdvanced } from "./advanced";

export function LibraryCard({
  api,
  identity,
  library,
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
  decisionProfiles: DecisionProfile[];
  scanning: boolean;
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  scan: () => void;
  openMetadata: () => void;
  openSchedule: () => void;
}) {
  const advanced = useAdvanced();
  const update = (body: Record<string, unknown>) =>
    void run(async () => {
      await api.request(`/api/v1/libraries/${library.id}`, "PATCH", body);
      await refresh();
    });
  return (
    <li className="library-card" data-unavailable={!library.available || undefined}>
      <header className="library-card-header">
        <div className="library-card-title">
          <h3>
            {library.protected && <Icon name="lock" />}
            {library.name}
          </h3>
          <p>
            {[
              libraryKindSummary(library),
              `${library.count} ${library.count === 1 ? "item" : "items"}`,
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
        </div>
      </header>
      <ul className="library-folders">
        {library.folders.map((folder) => {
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
              {library.folders.length > 1 && (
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
                  protectedLibrary={library.protected}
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
        {identity.adult && (
          <label className="library-toggle">
            <input
              type="checkbox"
              checked={library.protected}
              disabled={library.kinds.includes("adult")}
              onChange={(event) => update({ protected: event.target.checked })}
            />
            Protected by PIN
          </label>
        )}
        {advanced &&
          library.managed &&
          !library.protected &&
          holdsAnyKind(library, ["movie", "series", "anime"]) && (
            <label className="library-decision-profile">
              Decisions
              <select
                value={library.decision_profile_id ?? ""}
                onChange={(event) => {
                  const decision_profile_id = event.target.value || null;
                  void run(async () => {
                    await api.request(`/api/v1/libraries/${library.id}/decision-profile`, "PUT", {
                      decision_profile_id,
                    });
                    await refresh();
                  });
                }}
              >
                <option value="">Default</option>
                {decisionProfiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        <Advanced>
          <span className="library-card-links">
            <button className="link-button" onClick={openMetadata}>
              Metadata sources
            </button>
            <button className="link-button" onClick={openSchedule}>
              Scan schedule
            </button>
          </span>
        </Advanced>
      </footer>
    </li>
  );
}
