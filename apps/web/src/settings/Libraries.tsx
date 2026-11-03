import type { Api } from "@foxytail/sdk";
import type { DecisionProfile, Identity, Library, Profile } from "@foxytail/contracts";
import { useEffect, useState } from "react";
import { ActionForm } from "../ActionForm";
import { MetadataPolicy } from "../MetadataPolicy";
import { LibraryCard } from "./LibraryCard";
import { LibraryForm } from "./LibraryForm";
import { LibraryScanSchedule } from "../LibraryScanSchedule";
import { ActionDialog } from "../ActionDialog";
import { Disclosure } from "../Disclosure";

export function LibrarySettings({
  api,
  identity,
  libraries,
  profiles,
  refresh,
  run,
  decisionVersion,
}: {
  api: Api;
  identity: Identity;
  libraries: Library[];
  profiles: Profile[];
  refresh: () => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
  decisionVersion: number;
}) {
  const [decisionProfiles, setDecisionProfiles] = useState<DecisionProfile[]>([]);
  useEffect(() => {
    if (!identity.admin) return;
    void run(async () => {
      setDecisionProfiles(await api.request<DecisionProfile[]>("/api/v1/decision-profiles"));
    });
  }, [api, identity.admin, run, decisionVersion]);
  const [metadataLibrary, setMetadataLibrary] = useState<Library | null>(null);
  const [scanLibrary, setScanLibrary] = useState<Library | null>(null);
  const [scanning, setScanning] = useState<string | null>(null);
  return (
    <section className="settings-section">
      <div className="section-heading">
        <h2>Libraries</h2>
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
      <div className="library-access">
        <Disclosure label="Library access" expandedLabel="Library access">
          <ActionForm
            label="Grant access"
            success="Access granted."
            disabled={!libraries.length || !profiles.length}
            action={async (data) => {
              await api.request(`/api/v1/libraries/${data.get("library")}/grants`, "PUT", {
                profile_id: data.get("profile"),
                allow: true,
              });
              await refresh();
            }}
          >
            <label>
              Library
              <select name="library" required>
                {libraries.map((library) => (
                  <option key={library.id} value={library.id}>
                    {library.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Profile
              <select name="profile" required>
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}
                  </option>
                ))}
              </select>
            </label>
          </ActionForm>
        </Disclosure>
      </div>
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
