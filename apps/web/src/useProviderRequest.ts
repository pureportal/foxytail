import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity, Integration, Library, RequestCreated } from "@foxytail/contracts";
import {
  destinationLibraries,
  isDownloader,
  message,
  requestFromProvider,
} from "@foxytail/features";

export function useProviderRequest({
  api,
  identity,
  kind,
  integrationId,
  reference,
}: {
  api: Api;
  identity: Identity;
  kind: string;
  integrationId: string;
  reference: { entity: string; id: string };
}) {
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [destinations, setDestinations] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!identity.admin) return;
    let active = true;
    void Promise.all([
      api.request<Integration[]>("/api/v1/integrations"),
      api.request<Library[]>("/api/v1/libraries"),
    ])
      .then(([integrations, libraries]) => {
        if (!active) return;
        setIntegrations(integrations.filter((integration) => integration.enabled));
        setDestinations(
          destinationLibraries(libraries, kind).filter((entry) => !entry.protected).length,
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, identity.admin, kind]);
  const indexer = integrations.find((entry) => entry.kind === "newznab");
  const downloader = integrations.find((entry) => isDownloader(entry.kind) && entry.can_import);
  const automatic = Boolean(identity.admin && indexer && downloader && destinations);
  const submit = async (): Promise<RequestCreated | null> => {
    setBusy(true);
    setProblem("");
    try {
      const created = await requestFromProvider(
        api,
        {
          integration: integrationId,
          reference: { ...reference, locale: "en" },
          kind,
          scope: { type: "title" },
          protected: false,
        },
        automatic ? { downloader: downloader!.id, decisionProfile: null, language: "" } : null,
      );
      return created;
    } catch (error) {
      setProblem(message(error));
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { automatic, busy, problem, submit };
}
