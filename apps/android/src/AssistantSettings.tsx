import { useCallback, useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { ai_autopilot, ai_overview, type Api } from "@foxytail/sdk";
import { signInEndingMessage, type AssistantOverview } from "@foxytail/features";
import { AiSettings } from "./AiSettings";
import { AssistantHistory } from "./AssistantHistory";
import { ErrorNotice } from "./Notices";
import { Check, useStyles } from "./controls";
import { VoiceInput } from "./VoiceInput";

type Run = (work: () => Promise<void>) => Promise<void>;

export function AssistantSettings({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [overview, setOverview] = useState<AssistantOverview | null>(null);
  const [stale, setStale] = useState(false);
  const refresh = useCallback(async () => {
    setOverview(await ai_overview(api));
    setStale(false);
  }, [api]);
  const downloading = overview?.speech.state === "downloading";
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    const timer = setInterval(
      () => void refresh().catch(() => setStale(true)),
      downloading ? 2_000 : 15_000,
    );
    return () => clearInterval(timer);
  }, [refresh, downloading]);
  return (
    <ScrollView contentContainerStyle={[styles.form, { paddingBottom: 32 }]}>
      {stale && (
        <ErrorNotice message="Status could not be refreshed." dismiss={() => setStale(false)} />
      )}
      {overview?.signed_out && (
        <ErrorNotice message="AI is not connected. Sign in under Providers." />
      )}
      {overview?.sign_in_ending && (
        <ErrorNotice message={signInEndingMessage(overview.sign_in_ending)} />
      )}
      <AiSettings api={api} run={run} changed={refresh}>
        {overview?.ready && (
          <>
            <Check
              label="Autopilot"
              value={overview.autopilot}
              change={(enabled) =>
                void run(async () => {
                  await ai_autopilot(api, { enabled });
                  await refresh();
                })
              }
            />
            <VoiceInput api={api} run={run} status={overview.speech} refresh={refresh} />
            <AssistantHistory api={api} />
          </>
        )}
      </AiSettings>
    </ScrollView>
  );
}
