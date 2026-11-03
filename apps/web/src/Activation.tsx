import { useEffect, useMemo, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity, Profile } from "@foxytail/contracts";
import { DeviceApproval } from "./DeviceApproval";

export function Activation({
  api,
  identity,
  run,
  initialCode,
  onProfile,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  initialCode?: string;
  onProfile: (identity: Identity) => void;
}) {
  const client = useMemo(
    () => api.sessionClient(),
    [api, identity.session_id, identity.profile_id, identity.permissions_version],
  );
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [switching, setSwitching] = useState(false);
  const [approving, setApproving] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    setSwitching(false);
    setProfiles([]);
    void run(async () => {
      const result = await client.request<Profile[]>("/api/v1/profiles");
      if (current === generation.current) setProfiles(result);
    });
    return () => {
      generation.current++;
    };
  }, [client, run]);
  return (
    <main className="connection-page">
      <section className="connection-card">
        <h1>Pair device</h1>
        <p className="server-address">{api.origin || window.location.origin}</p>
        <label htmlFor="activation-profile">Profile</label>
        <select
          id="activation-profile"
          value={identity.profile_id}
          disabled={switching || approving || !profiles.length}
          onChange={(event) => {
            const wanted = event.target.value;
            const current = generation.current;
            setSwitching(true);
            void run(async () => {
              try {
                const restored = await api.activateProfile(wanted);
                if (current === generation.current) onProfile(restored);
              } finally {
                if (current === generation.current) setSwitching(false);
              }
            });
          }}
        >
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
        {!switching && (
          <DeviceApproval
            api={api}
            identity={identity}
            run={run}
            initialCode={initialCode}
            onBusyChange={setApproving}
          />
        )}
      </section>
    </main>
  );
}
