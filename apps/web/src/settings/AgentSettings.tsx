import {
  AccessTokens,
  ConnectAgent,
  createIntegrationsClient,
  Webhooks,
} from "@pureportal/integrations-react";
import type { Api } from "@foxytail/sdk";
import { useMemo, type ReactNode } from "react";
import { AuthKit } from "../auth/AuthKit";
import "./account-panel.css";

async function needsApproval(response: Response) {
  if (response.status !== 403) return false;
  const problem: unknown = await response.clone().json();
  return (
    typeof problem === "object" &&
    problem !== null &&
    "reason" in problem &&
    problem.reason === "step_up_required"
  );
}

function useIntegrationsClient(api: Api) {
  return useMemo(
    () =>
      createIntegrationsClient({
        fetch: async (input, init) => {
          const headers = new Headers(init?.headers);
          if (api.identity) headers.set("X-CSRF-Token", api.identity.csrf);
          const response = await fetch(input, { ...init, headers });
          return (await needsApproval(response)) && (await api.requestApproval())
            ? fetch(input, { ...init, headers })
            : response;
        },
      }),
    [api],
  );
}

function AgentSection({ children }: { children: ReactNode }) {
  return (
    <section className="settings-section account-panel">
      <AuthKit locale="en">{children}</AuthKit>
    </section>
  );
}

export function ConnectAgentSettings() {
  return (
    <AgentSection>
      <div className="agent-targets">
        <ConnectAgent slug="foxytail" name="Foxytail" mcpUrl={`${window.location.origin}/mcp`} />
      </div>
    </AgentSection>
  );
}

export function AccessTokenSettings({ api }: { api: Api }) {
  const client = useIntegrationsClient(api);
  return (
    <AgentSection>
      <AccessTokens client={client} />
    </AgentSection>
  );
}

export function WebhookSettings({ api }: { api: Api }) {
  const client = useIntegrationsClient(api);
  return (
    <AgentSection>
      <Webhooks client={client} />
    </AgentSection>
  );
}
