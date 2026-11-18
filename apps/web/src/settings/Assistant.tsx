import { useCallback, useEffect, useState } from "react";
import { ai_overview, type Api } from "@foxytail/sdk";
import {
  type AssistantConnection as Connection,
  type AssistantOverview as Overview,
} from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { Icon } from "../Icon";
import { AssistantConnect } from "./AssistantConnect";
import { AssistantFeatures } from "./AssistantFeatures";
import { AssistantHistory } from "./AssistantHistory";
import { AssistantProviders } from "./AssistantProviders";
import "./assistant.css";

type Run = (work: () => Promise<void>) => Promise<void>;

function connectable(overview: Overview) {
  return overview.providers.some(
    (provider) =>
      provider.available &&
      !overview.connections.some(
        (connection) => connection.provider === provider.provider && connection.state === "ready",
      ),
  );
}

export function AssistantSettings({ api, run }: { api: Api; run: Run }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [stale, setStale] = useState(false);
  const [connecting, setConnecting] = useState<{ resume: Connection | null } | null>(null);
  const refresh = useCallback(async () => {
    setOverview(await ai_overview(api));
    setStale(false);
  }, [api]);
  const changing =
    overview?.speech.state === "downloading" ||
    overview?.connections.some((connection) => connection.state === "signing_in");
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    const timer = window.setInterval(
      () => void refresh().catch(() => setStale(true)),
      changing ? 1_500 : 15_000,
    );
    return () => window.clearInterval(timer);
  }, [refresh, changing]);
  const connect = (resume: Connection | null) => setConnecting({ resume });
  const connected = overview !== null && overview.connections.length > 0;
  return (
    <section className="settings-list assistant-settings" aria-busy={!overview}>
      <div className="section-heading">
        <h2 className="settings-page-title">AI</h2>
        {connected && connectable(overview) && (
          <button type="button" className="primary button-with-icon" onClick={() => connect(null)}>
            <Icon name="plus" />
            Connect AI
          </button>
        )}
      </div>
      {stale && <ErrorNotice message="Status could not be refreshed." />}
      {overview && (
        <>
          <AssistantProviders
            api={api}
            run={run}
            refresh={refresh}
            overview={overview}
            connect={connect}
          />
          {connected && (
            <AssistantFeatures api={api} run={run} refresh={refresh} overview={overview} />
          )}
          {connected && <AssistantHistory api={api} />}
          {connecting && (
            <AssistantConnect
              api={api}
              overview={overview}
              resume={connecting.resume}
              refresh={refresh}
              onClose={() => {
                setConnecting(null);
                void refresh().catch(() => setStale(true));
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
