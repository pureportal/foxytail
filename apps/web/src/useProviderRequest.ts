import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity, Integration, Library, RequestCreated } from "@foxytail/contracts";
import { destinationLibraries, isDownloader, message } from "@foxytail/features";
import { operationResult } from "./DiscoverDetails";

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
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [library, setLibrary] = useState("");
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
        const targets = destinationLibraries(libraries, kind).filter((entry) => !entry.protected);
        setIntegrations(integrations.filter((integration) => integration.enabled));
        setLibraries(targets);
        setLibrary(targets[0]?.id ?? "");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, identity.admin, kind]);
  const indexer = integrations.find((entry) => entry.kind === "newznab");
  const downloader = integrations.find((entry) => isDownloader(entry.kind) && entry.can_import);
  const automatic = Boolean(identity.admin && indexer && downloader && library);
  const submit = async (): Promise<RequestCreated | null> => {
    setBusy(true);
    setProblem("");
    try {
      const started = await api.request<{ id: string }>("/api/v1/requests/from-provider", "POST", {
        integration_id: integrationId,
        reference: { ...reference, locale: "en" },
        kind,
        scope: { type: "title" },
        protected: false,
      });
      const finished = await operationResult(api, started.id);
      const created = (finished.result as { request: RequestCreated }).request;
      if (automatic && created.status === "monitoring") {
        const existing = await api.request<{ generation: string } | null>(
          `/api/v1/requests/${created.id}/search-monitor`,
        );
        await api.request(`/api/v1/requests/${created.id}/search-monitor`, "PUT", {
          generation: existing?.generation ?? null,
          indexer_id: indexer!.id,
          decision_profile_id: null,
          policy: {},
          enabled: true,
          interval_seconds: 3600,
          next_search_at: null,
          automatic: {
            downloader_id: downloader!.id,
            library_id: library,
            folder_id: null,
            category: "",
          },
        });
      }
      return created;
    } catch (error) {
      setProblem(message(error));
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { libraries, library, setLibrary, automatic, busy, problem, submit };
}
