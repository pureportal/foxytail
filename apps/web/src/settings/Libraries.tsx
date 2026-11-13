import type { Api } from "@foxytail/sdk";
import type { DecisionProfile, Identity, Library } from "@foxytail/contracts";
import { useEffect, useState } from "react";
import { isStandardLibrary } from "@foxytail/features";
import { MetadataPolicy } from "../MetadataPolicy";
import { LibraryCard } from "./LibraryCard";
import { LibraryForm } from "./LibraryForm";
import { StandardLibraryCard } from "./StandardLibraryCard";
import { LibraryScanSchedule } from "../LibraryScanSchedule";
import { ActionDialog } from "../ActionDialog";
import { notify } from "../Toasts";
import { useAdvanced } from "./advanced";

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
  const advanced = useAdvanced();
  const [decisionProfiles, setDecisionProfiles] = useState<DecisionProfile[]>([]);
  useEffect(() => {
    if (!advanced) return;
    void run(async () => {
      setDecisionProfiles(await api.request<DecisionProfile[]>("/api/v1/decision-profiles"));
    });
  }, [api, advanced, run]);
  const [metadataLibrary, setMetadataLibrary] = useState<Library | null>(null);
  const [scanLibrary, setScanLibrary] = useState<Library | null>(null);
  const [scanning, setScanning] = useState<string | null>(null);
  const scan = (library: Library) => {
    setScanning(library.id);
    void run(async () => {
      try {
        await api.request(`/api/v1/libraries/${library.id}/scan`, "POST");
        for (const child of libraries.filter((entry) => entry.parent_id === library.id))
          await api.request(`/api/v1/libraries/${child.id}/scan`, "POST");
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
            sections={[library, ...libraries.filter((entry) => entry.parent_id === library.id)]}
            decisionProfiles={decisionProfiles}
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
            sections={[library, ...libraries.filter((entry) => entry.parent_id === library.id)]}
            decisionProfiles={decisionProfiles}
            scanning={scanning === library.id}
            refresh={refresh}
            run={run}
            scan={() => scan(library)}
            openMetadata={() => setMetadataLibrary(library)}
            openSchedule={() => setScanLibrary(library)}
          />
        ))}
      </ul>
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
