import { catalog_delete_library, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { useConfirm } from "../Confirmation";
import { Icon } from "../Icon";
import { Advanced } from "./advanced";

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
  openMetadata,
  openSchedule,
}: {
  openMetadata: () => void;
  openSchedule: () => void;
}) {
  return (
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
  );
}
