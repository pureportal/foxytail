import {
  AccessTokens,
  ConnectAgent,
  createIntegrationsClient,
  Webhooks,
} from "@pureportal/integrations-react";
import type { Api } from "@foxytail/sdk";
import { useMemo, type ReactNode } from "react";
import { AuthKit } from "../auth/AuthKit";

function useIntegrationsClient(api: Api) {
  return useMemo(
    () =>
      createIntegrationsClient({
        fetch: (input, init) => {
          const headers = new Headers(init?.headers);
          if (api.identity) headers.set("X-CSRF-Token", api.identity.csrf);
          return fetch(input, { ...init, headers });
        },
      }),
    [api],
  );
}

function AgentSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AuthKit locale="en">
      <section className="settings-section agent-section">
        <h2 className="settings-page-title">{title}</h2>
        {children}
      </section>
    </AuthKit>
  );
}

export function ConnectAgentSettings() {
  return (
    <AgentSection title="Connect an agent">
      <ConnectAgent slug="foxytail" name="Foxytail" mcpUrl={`${window.location.origin}/mcp`} />
    </AgentSection>
  );
}

export function AccessTokenSettings({ api }: { api: Api }) {
  const client = useIntegrationsClient(api);
  return (
    <AgentSection title="Access tokens">
      <AccessTokens client={client} />
    </AgentSection>
  );
}

export function WebhookSettings({ api }: { api: Api }) {
  const client = useIntegrationsClient(api);
  return (
    <AgentSection title="Webhooks">
      <Webhooks client={client} />
    </AgentSection>
  );
}
