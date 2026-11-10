import { catalog_delete_library, type Api } from "@foxytail/sdk";
import type { DecisionProfile, Library } from "@foxytail/contracts";
import { holdsAnyKind } from "@foxytail/features";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import { Advanced, useAdvanced } from "./advanced";

export function DeleteLibraryButton({
  api,
  library,
  refresh,
  run,
}: {
  api: Api;
  library: Library;
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const confirm = useConfirm();
  return (
    <button
      className="icon-button"
      aria-label={`Delete ${library.name}`}
      onClick={() =>
        void run(async () => {
          if (
            !(await confirm(
              `${library.name} and its titles will be removed from Foxytail. Files on disk stay.`,
              "Delete library",
            ))
          )
            return;
          await catalog_delete_library(api, { id: library.id });
          await refresh();
        })
      }
    >
      <Icon name="trash" />
    </button>
  );
}

export function LibraryOptions({
  api,
  library,
  decisionProfiles,
  refresh,
  run,
  openMetadata,
  openSchedule,
}: {
  api: Api;
  library: Library;
  decisionProfiles: DecisionProfile[];
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  openMetadata: () => void;
  openSchedule: () => void;
}) {
  const advanced = useAdvanced();
  return (
    <>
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
    </>
  );
}
