import type { Api } from "@foxytail/sdk";
import type { DecisionProfile, Identity, Library } from "@foxytail/contracts";
import { useEffect, useState } from "react";
import { MetadataPolicy } from "../MetadataPolicy";
import { LibraryCard } from "./LibraryCard";
import { LibraryForm } from "./LibraryForm";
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
  return (
    <section className="settings-list">
      <div className="section-heading">
        <h2 className="settings-page-title">Libraries</h2>
        <ActionDialog label="Add library" icon="plus" primary>
          {(close) => (
            <LibraryForm
              api={api}
              identity={identity}
              onSaved={async () => {
                await refresh();
                close();
              }}
            />
          )}
        </ActionDialog>
      </div>
      <ul className="library-cards">
        {libraries.map((library) => (
          <LibraryCard
            key={library.id}
            api={api}
            identity={identity}
            library={library}
            decisionProfiles={decisionProfiles}
            scanning={scanning === library.id}
            refresh={refresh}
            run={run}
            scan={() => {
              setScanning(library.id);
              void run(async () => {
                try {
                  await api.request(`/api/v1/libraries/${library.id}/scan`, "POST");
                  notify(`${library.name} scan started`);
                  await refresh();
                } finally {
                  setScanning(null);
                }
              });
            }}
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
