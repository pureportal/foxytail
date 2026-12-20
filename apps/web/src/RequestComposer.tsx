import { useEffect, useState } from "react";
import type { ManualRequestDraft } from "@foxytail/features";
import { allPages, list_title_providers, type Api } from "@foxytail/sdk";
import type { SearchProvider } from "@foxytail/contracts";
import { ProviderRequestForm } from "./ProviderRequestForm";
import { ManualRequestForm } from "./ManualRequestForm";
import { SectionSpinner } from "./Spinner";

export function RequestComposer({
  api,
  model,
  run,
  created,
}: {
  api: Api;
  model: ManualRequestDraft;
  run: (work: () => Promise<void>) => Promise<void>;
  created: () => Promise<void>;
}) {
  const [providers, setProviders] = useState<SearchProvider[] | null>(null);
  const [manual, setManual] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => () => model.clear(), [model]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void run(async () => {
      try {
        const result = await allPages((query) => list_title_providers(api, query));
        if (active) {
          setProviders(result);
          setManual(result.length === 0);
        }
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [api, run, attempt]);
  if (!providers)
    return loading ? (
      <SectionSpinner label="Loading request options" />
    ) : (
      <button onClick={() => setAttempt((value) => value + 1)}>Retry request options</button>
    );
  return (
    <>
      {providers.length > 0 && (
        <nav className="view-tabs" aria-label="Request method">
          <button aria-current={!manual ? "page" : undefined} onClick={() => setManual(false)}>
            Find a title
          </button>
          <button aria-current={manual ? "page" : undefined} onClick={() => setManual(true)}>
            Enter a title
          </button>
        </nav>
      )}
      <div hidden={manual}>
        <ProviderRequestForm api={api} providers={providers} run={run} created={created} />
      </div>
      <div hidden={!manual}>
        <ManualRequestForm model={model} run={run} created={created} />
      </div>
    </>
  );
}
