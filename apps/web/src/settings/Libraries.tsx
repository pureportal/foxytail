import type { Api } from "@foxytail/sdk";
import type { Identity, Library } from "@foxytail/contracts";
import { useState } from "react";
import { isStandardLibrary, librarySections, startLibraryScan } from "@foxytail/features";
import { MetadataPolicy } from "../MetadataPolicy";
import { LibraryCard } from "./LibraryCard";
import { LibraryForm } from "./LibraryForm";
import { RemovedTitles } from "./RemovedTitles";
import { StandardLibraryCard } from "./StandardLibraryCard";
import { LibraryScanSchedule } from "../LibraryScanSchedule";
import { ActionDialog } from "../ActionDialog";
import { notify } from "../Toasts";

export function LibrarySettings({
  api,
  identity,
  libraries,
  refresh,
  run,
}: {
  api: Api;
  identity: Identity;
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
  const standard = libraries.filter((library) => !library.parent_id && isStandardLibrary(library));
  const custom = libraries.filter((library) => !library.parent_id && !isStandardLibrary(library));
  return (
    <section className="settings-list">
      <div className="section-heading">
        <h2 className="settings-page-title">Libraries</h2>
        <ActionDialog label="Add library" icon="plus" primary>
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
      </div>
      <ul className="library-cards">
        {standard.map((library) => (
          <StandardLibraryCard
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
        {custom.map((library) => (
          <LibraryCard
            key={library.id}
            api={api}
            identity={identity}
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
