import { useEffect, useState } from "react";
import type { ActivityOverview, PlaybackRecord, components } from "@foxytail/contracts";
import { list_plays, get_active_streams, type Api } from "@foxytail/sdk";
import { message, serverHints, streamLabel } from "@foxytail/features";
import { ErrorNotice } from "../ErrorNotice";
import { Icon } from "../Icon";
import { SectionSpinner } from "../Spinner";
import { ActivityStream } from "./ActivityStream";
import "./activity.css";

const STREAMS_INTERVAL_MS = 5_000;
const HISTORY_INTERVAL_MS = 30_000;
const HISTORY_PAGE = 50;

function mergeLatest(current: PlaybackRecord[] | null, page: PlaybackRecord[]) {
  const oldest = page.at(-1)?.startedAt;
  if (!current || !oldest) return page;
  const fresh = new Set(page.map((record) => record.id));
  return [
    ...page,
    ...current.filter((record) => record.startedAt < oldest && !fresh.has(record.id)),
  ];
}

function percent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function when(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function outcome(record: PlaybackRecord) {
  if (record.live) return "Watching";
  if (record.completed) return "Finished";
  return record.duration ? `Stopped at ${percent(record.position / record.duration)}` : "Stopped";
}

function ServerSummary({ server }: { server: ActivityOverview["server"] }) {
  const parts = [
    server.cpu != null ? `CPU ${percent(server.cpu)}` : null,
    server.load != null ? `Load ${server.load.toFixed(2)} / ${server.cores} cores` : null,
    server.memoryUsed != null && server.memoryTotal
      ? `Memory ${percent(server.memoryUsed / server.memoryTotal)}`
      : null,
  ].filter(Boolean);
  const hints = serverHints(server);
  if (!parts.length && !hints.length) return null;
  return (
    <div className="activity-server">
      <Icon name="server" />
      <span>{parts.join(" · ")}</span>
      {hints.map((hint) => (
        <strong key={hint.code}>
          <Icon name="warning" />
          {hint.label}
        </strong>
      ))}
    </div>
  );
}

function HistoryRow({ record }: { record: PlaybackRecord }) {
  const dropped = record.frames ? record.droppedFrames / record.frames : 0;
  const problems = [
    record.stalls ? `Waited ${record.stalls}×` : null,
    dropped >= 0.01 ? `${percent(dropped)} frames dropped` : null,
  ].filter(Boolean);
  return (
    <li className="activity-record" data-live={record.live || undefined}>
      <div>
        <strong>{record.title}</strong>
        {record.context && <span>{record.context}</span>}
      </div>
      <div className="muted">
        {record.viewers.join(", ")} · {record.deviceName}
      </div>
      <div className="muted">
        <time dateTime={record.startedAt}>{when(record.startedAt)}</time> ·{" "}
        {streamLabel(record.mode)}
      </div>
      <div className="activity-outcome" data-finished={record.completed || undefined}>
        {outcome(record)}
        {problems.length > 0 && <span>{problems.join(" · ")}</span>}
      </div>
    </li>
  );
}

export function ActivitySettings({
  api,
  accounts,
  visible,
}: {
  api: Api;
  accounts: components["schemas"]["Account"][];
  visible: boolean;
}) {
  const [overview, setOverview] = useState<ActivityOverview | null>(null);
  const [history, setHistory] = useState<PlaybackRecord[] | null>(null);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [account, setAccount] = useState("");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) return;
    let active = true;
    const refresh = () =>
      get_active_streams(api)
        .then((result) => {
          if (active) setOverview(result);
        })
        .catch((failure: unknown) => {
          if (active) setError(message(failure));
        });
    void refresh();
    const timer = window.setInterval(() => void refresh(), STREAMS_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [api, visible]);

  useEffect(() => {
    setHistory(null);
    setCursor(undefined);
  }, [account]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    const refresh = () =>
      list_plays(api, { limit: HISTORY_PAGE, ...(account ? { account } : {}) })
        .then((page) => {
          if (!active) return;
          setHistory((current) => mergeLatest(current, page.items));
          setCursor((current) => (current === undefined ? page.nextCursor : current));
        })
        .catch((failure: unknown) => {
          if (active) setError(message(failure));
        });
    void refresh();
    const timer = window.setInterval(() => void refresh(), HISTORY_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [api, account, visible]);

  const older = async () => {
    if (!cursor) return;
    setLoadingOlder(true);
    try {
      const page = await list_plays(api, {
        cursor,
        limit: HISTORY_PAGE,
        ...(account ? { account } : {}),
      });
      setHistory((current) => [...(current ?? []), ...page.items]);
      setCursor(page.nextCursor);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setLoadingOlder(false);
    }
  };

  return (
    <div className="settings-list">
      {error && <ErrorNotice message={error} dismiss={() => setError("")} />}
      <section className="settings-section activity-now" aria-busy={!overview}>
        <h3>Now playing</h3>
        <div className="activity-now-streams" tabIndex={0} role="group" aria-label="Streams">
          {!overview && <SectionSpinner label="Loading" />}
          {overview && overview.streams.length === 0 && <p className="muted">Nothing playing</p>}
          {overview && overview.streams.length > 0 && (
            <ul className="activity-streams">
              {overview.streams.map((stream) => (
                <ActivityStream key={stream.record.id} stream={stream} server={overview.server} />
              ))}
            </ul>
          )}
        </div>
        {overview && <ServerSummary server={overview.server} />}
      </section>
      <section className="settings-section" aria-busy={!history}>
        <div className="settings-heading activity-heading">
          <h3>History</h3>
          <select
            aria-label="Viewer"
            value={account}
            onChange={(event) => setAccount(event.target.value)}
          >
            <option value="">Everyone</option>
            {accounts.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </div>
        {!history && <SectionSpinner label="Loading" />}
        {history && history.length === 0 && <p className="muted">Nothing watched yet</p>}
        {history && history.length > 0 && (
          <ul className="activity-history">
            {history.map((record) => (
              <HistoryRow key={record.id} record={record} />
            ))}
          </ul>
        )}
        {cursor && (
          <button type="button" disabled={loadingOlder} onClick={() => void older()}>
            Load more
          </button>
        )}
      </section>
    </div>
  );
}
