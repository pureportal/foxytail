import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView } from "react-native";
import type { ManualRequestDraft } from "@foxytail/features";
import { metadata_search_providers, type Api } from "@foxytail/sdk";
import type { SearchProvider } from "@foxytail/contracts";
import { Button } from "./controls";
import { ManualRequestForm } from "./ManualRequestForm";
import { Tabs } from "./PageHeading";
import { ProviderRequestForm } from "./ProviderRequestForm";
import { ThemedModal } from "./ThemedModal";
import { usePalette } from "./palette";

type Method = "find" | "enter";

const methods = [
  ["find", "Find a title"],
  ["enter", "Enter a title"],
] as const;

export function RequestComposer({
  api,
  model,
  run,
  created,
  close,
}: {
  api: Api;
  model: ManualRequestDraft;
  run: (work: () => Promise<void>) => Promise<void>;
  created: () => Promise<void>;
  close: () => void;
}) {
  const palette = usePalette();
  const [providers, setProviders] = useState<SearchProvider[] | null>(null);
  const [method, setMethod] = useState<Method>("find");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void run(async () => {
      try {
        const result = await metadata_search_providers(api);
        if (!active) return;
        setProviders(result);
        setMethod(result.length ? "find" : "enter");
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [api, run, attempt]);
  return (
    <ThemedModal title="Request a title" close={close}>
      {!providers ? (
        loading ? (
          <ActivityIndicator color={palette.accent} />
        ) : (
          <Button
            preferredFocus
            title="Retry request options"
            action={() => setAttempt((value) => value + 1)}
          />
        )
      ) : (
        <>
          {providers.length > 0 && <Tabs options={methods} value={method} change={setMethod} />}
          <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
            {method === "find" ? (
              <ProviderRequestForm api={api} providers={providers} run={run} created={created} />
            ) : (
              <ManualRequestForm model={model} run={run} created={created} />
            )}
          </ScrollView>
        </>
      )}
    </ThemedModal>
  );
}
