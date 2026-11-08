import type { Api } from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { DeviceApproval } from "./DeviceApproval";

export function Activation({
  api,
  identity,
  run,
  initialCode,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  initialCode?: string;
}) {
  return (
    <main className="connection-page">
      <section className="connection-card">
        <h1>Pair device</h1>
        <p className="server-address">{api.origin || window.location.origin}</p>
        <p className="activation-account">{identity.profile_name}</p>
        <DeviceApproval api={api} identity={identity} run={run} initialCode={initialCode} />
      </section>
    </main>
  );
}
