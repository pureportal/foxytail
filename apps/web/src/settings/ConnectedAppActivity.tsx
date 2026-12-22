import type { components } from "@foxytail/contracts";
import { list_connected_app_audit_records, type Api } from "@foxytail/sdk";
import { useState } from "react";
import { Icon } from "../Icon";

export type AuditPage = Awaited<ReturnType<typeof list_connected_app_audit_records>>;
type AuditRecord = components["schemas"]["AuditRecord"];

const DAY_MS = 24 * 60 * 60_000;

const OUTCOME: Record<AuditRecord["outcome"], string> = {
  success: "Done",
  error: "Failed",
  input_required: "Asked for confirmation",
  task: "Started a job",
};

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function alertText(alert: AuditRecord["alerts"][number], record: AuditRecord) {
  switch (alert) {
    case "first_call":
      return `First call to ${record.tool}`;
    case "call_spike":
      return "Unusually many calls today";
    case "write_spike":
      return "Unusually many changes today";
  }
}

export function recentAlerts(page: AuditPage | undefined) {
  const since = Date.now() - DAY_MS;
  return [
    ...new Set(
      (page?.items ?? [])
        .filter((record) => Date.parse(record.at) > since)
        .flatMap((record) => record.alerts.map((alert) => alertText(alert, record))),
    ),
  ];
}

export function ConnectedAppActivity({
  api,
  id,
  page,
  run,
}: {
  api: Api;
  id: string;
  page: AuditPage;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [shown, setShown] = useState(page);
  const [loading, setLoading] = useState(false);
  async function more() {
    if (!shown.nextCursor) return;
    setLoading(true);
    await run(async () => {
      try {
        const next = await list_connected_app_audit_records(
          api,
          { id },
          { cursor: shown.nextCursor ?? undefined },
        );
        setShown({ items: [...shown.items, ...next.items], nextCursor: next.nextCursor });
      } finally {
        setLoading(false);
      }
    });
  }
  if (!shown.items.length) return <p className="muted">No tool calls</p>;
  return (
    <>
      <ol className="connected-app-activity">
        {shown.items.map((record) => (
          <li key={record.id}>
            <span>{dateTime(record.at)}</span>
            <strong>
              {record.operation && record.operation !== record.tool
                ? `${record.tool} · ${record.operation}`
                : record.tool}
            </strong>
            <span>
              {[
                record.write ? "Write" : "Read",
                record.code
                  ? `${OUTCOME[record.outcome]} (${record.code})`
                  : OUTCOME[record.outcome],
              ].join(" · ")}
            </span>
            {record.alerts.map((alert) => (
              <span key={alert} className="device-warning">
                <Icon name="warning" />
                {alertText(alert, record)}
              </span>
            ))}
          </li>
        ))}
      </ol>
      {shown.nextCursor && (
        <button disabled={loading} onClick={() => void more()}>
          Show more
        </button>
      )}
    </>
  );
}
