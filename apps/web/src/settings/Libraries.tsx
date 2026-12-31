import type { Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import { useState } from "react";
import { librarySections, startLibraryScan } from "@foxytail/features";
import { MetadataPolicy } from "../MetadataPolicy";
import { LibraryCard } from "./LibraryCard";
import { LibraryForm } from "./LibraryForm";
import { RemovedTitles } from "./RemovedTitles";
import { LibraryScanSchedule } from "../LibraryScanSchedule";
import { SettingsActions } from "./SettingsPage";
import { ActionDialog } from "../ActionDialog";
import { notify } from "../Toasts";
import "./libraries.css";

export function LibrarySettings({
  api,
  libraries,
  refresh,
  run,
}: {
  api: Api;
  libraries: Library[];
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [metadataLibrary, setMetadataLibrary] = useState<Library | null>(null);
  const [scanLibrary, setScanLibrary] = useState<Library | null>(null);
  const [scanning, setScanning] = useState<string | null>(null);
  const scan = (library: Library) => {
    setScanning(library.id);
    void run(async () => {
      try {
        await startLibraryScan(api, libraries, library);
        notify(`${library.name} scan started`);
        await refresh();
      } finally {
        setScanning(null);
      }
    });
  };
  return (
    <section className="settings-list">
      <SettingsActions>
        <ActionDialog label="Add library" icon="plus" primary steady="compact">
          {(close) => (
            <LibraryForm
              api={api}
              onSaved={async () => {
                await refresh();
                close();
              }}
            />
          )}
        </ActionDialog>
      </SettingsActions>
      {libraries.length === 0 && (
        <div className="settings-empty">
          <p>No libraries</p>
        </div>
      )}
      <ul className="library-cards">
        {libraries
          .filter((library) => !library.parentId)
          .map((library) => (
            <LibraryCard
              key={library.id}
              api={api}
              library={library}
              sections={librarySections(libraries, library)}
              scanning={scanning === library.id}
              refresh={refresh}
              run={run}
              scan={() => scan(library)}
              openMetadata={() => setMetadataLibrary(library)}
              openSchedule={() => setScanLibrary(library)}
            />
          ))}
      </ul>
      <RemovedTitles api={api} revision={libraries} run={run} />
      {scanLibrary && (
        <LibraryScanSchedule api={api} library={scanLibrary} onClose={() => setScanLibrary(null)} />
      )}
      {metadataLibrary && (
        <MetadataPolicy
          api={api}
          library={metadataLibrary}
          onClose={() => setMetadataLibrary(null)}
        />
      )}
    </section>
  );
}
