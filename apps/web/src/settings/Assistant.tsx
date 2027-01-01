import { useCallback, useEffect, useMemo, useState } from "react";
import { AiSettingsPanel, createAiSettingsClient } from "@pureportal/ai-react";
import { ai_overview, ApiError, type Api } from "@foxytail/sdk";
import { signInEndingMessage, type AssistantOverview as Overview } from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { PageSpinner } from "../Spinner";
import { AssistantFeatures } from "./AssistantFeatures";
import { AssistantHistory } from "./AssistantHistory";
import "./ai-panel.css";
import "./assistant.css";

type Run = (work: () => Promise<void>) => Promise<void>;

function settingsClient(api: Api, changed: () => void) {
  return createAiSettingsClient({
    basePath: "/api/v1/ai/settings",
    fetch: async (input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      try {
        const answer = await api.request(String(input), init?.method, body);
        if (init?.method !== "GET") changed();
        return Response.json(answer);
      } catch (error) {
        if (error instanceof ApiError)
          return Response.json({ error: error.code }, { status: error.status });
        throw error;
      }
    },
  });
}

export function AssistantSettings({ api, run }: { api: Api; run: Run }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [panelLoaded, setPanelLoaded] = useState(false);
  const [stale, setStale] = useState(false);
  const refresh = useCallback(async () => {
    setOverview(await ai_overview(api));
    setStale(false);
  }, [api]);
  const client = useMemo(() => {
    const settings = settingsClient(api, () => void refresh().catch(() => setStale(true)));
    return {
      ...settings,
      overview: () => settings.overview().finally(() => setPanelLoaded(true)),
    };
  }, [api, refresh]);
  const downloading = overview?.speech.state === "downloading";
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    const timer = window.setInterval(
      () => void refresh().catch(() => setStale(true)),
      downloading ? 1_500 : 15_000,
    );
    return () => window.clearInterval(timer);
  }, [refresh, downloading]);
  const loaded = overview !== null && panelLoaded;
  return (
    <>
      {!loaded && <PageSpinner label="Loading AI settings" />}
      <div className="settings-list assistant-settings" hidden={!loaded}>
        {stale && <ErrorNotice message="Status could not be refreshed." />}
        {overview?.signed_out && (
          <ErrorNotice message="AI is not connected. Sign in under Providers." />
        )}
        {overview?.sign_in_ending && (
          <ErrorNotice message={signInEndingMessage(overview.sign_in_ending)} />
        )}
        <AiSettingsPanel client={client} locale="en" />
        {overview?.ready && (
          <>
            <AssistantFeatures api={api} run={run} refresh={refresh} overview={overview} />
            <AssistantHistory api={api} />
          </>
        )}
      </div>
    </>
  );
}
