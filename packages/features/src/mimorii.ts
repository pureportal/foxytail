import type { components } from "@foxytail/contracts";

type ConnectionStatus = components["schemas"]["ConnectionStatus"];
export type MimoriiMetric = components["schemas"]["MetricDefinition"];
export type MimoriiPolicy = components["schemas"]["ReportingPolicy"];

export const mimoriiDefaultUrl = "https://mimorii.app";

const mimoriiErrors: Record<string, string> = {
  approval_cancelled: "",
  mimorii_invalid_url: "Enter an HTTPS Mimorii server URL.",
  mimorii_invalid_code: "Paste the enrollment code from Mimorii.",
  mimorii_code_rejected: "The code was rejected. Create a new enrollment code in Mimorii.",
  mimorii_unreachable: "Mimorii could not be reached. Check the server URL and try again.",
  mimorii_report_rejected: "Mimorii rejected the report. Check the monitor and try again.",
};

export function mimoriiError(code: string | null | undefined, fallback: string) {
  return (code ? mimoriiErrors[code] : undefined) ?? fallback;
}

export function mimoriiFailure(failure: unknown, fallback: string) {
  return mimoriiError(failure instanceof Error ? failure.message : null, fallback);
}

export function mimoriiEnrollmentUrl(baseUrl: string) {
  let url: URL;
  try {
    url = new URL(baseUrl.trim());
  } catch {
    return null;
  }
  const local =
    url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !local) || url.username || url.password) return null;
  const path = url.pathname.replace(/\/$/, "").replace(/\/api$/, "");
  return `${url.origin}${path}/app/monitoring/heartbeats?connect=foxytail`;
}

export function mimoriiStatusLabel(status: ConnectionStatus) {
  return !status.enabled ? "Reporting paused" : status.lastError ? "Reports failing" : "Connected";
}

export function mimoriiPolicy(status: ConnectionStatus): MimoriiPolicy {
  return {
    enabled: status.enabled,
    reportProblems: status.reportProblems,
    metrics: status.metrics,
  };
}

export function mimoriiMetricGroups(available: MimoriiMetric[]) {
  return [...new Set(available.map((metric) => metric.group))].map((group) => ({
    group,
    metrics: available.filter((metric) => metric.group === group),
  }));
}

export function mimoriiGroupSelected(policy: MimoriiPolicy, metrics: MimoriiMetric[]) {
  return metrics.every((metric) => policy.metrics.includes(metric.key));
}

export function toggleMimoriiGroup(policy: MimoriiPolicy, metrics: MimoriiMetric[]): MimoriiPolicy {
  return {
    ...policy,
    metrics: mimoriiGroupSelected(policy, metrics)
      ? policy.metrics.filter((key) => !metrics.some((metric) => metric.key === key))
      : [...new Set([...policy.metrics, ...metrics.map((metric) => metric.key)])],
  };
}

export function toggleMimoriiMetric(
  policy: MimoriiPolicy,
  key: string,
  selected: boolean,
): MimoriiPolicy {
  return {
    ...policy,
    metrics: selected
      ? [...policy.metrics, key]
      : policy.metrics.filter((metric) => metric !== key),
  };
}
