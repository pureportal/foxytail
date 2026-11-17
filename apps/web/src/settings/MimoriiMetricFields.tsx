import {
  mimoriiGroupSelected,
  mimoriiMetricGroups,
  toggleMimoriiGroup,
  toggleMimoriiMetric,
} from "@foxytail/features";

export type MetricDefinition = { key: string; label: string; group: string };
export type ReportingPolicy = { enabled: boolean; report_problems: boolean; metrics: string[] };

export function MimoriiMetricFields({
  policy,
  available,
  disabled,
  onChange,
}: {
  policy: ReportingPolicy;
  available: MetricDefinition[];
  disabled: boolean;
  onChange: (policy: ReportingPolicy) => void;
}) {
  return (
    <fieldset disabled={disabled}>
      <label className="row">
        <input
          type="checkbox"
          checked={policy.enabled}
          onChange={(event) => onChange({ ...policy, enabled: event.target.checked })}
        />
        Send reports
      </label>
      <label className="row">
        <input
          type="checkbox"
          checked={policy.report_problems}
          onChange={(event) => onChange({ ...policy, report_problems: event.target.checked })}
        />
        Alert on problems in selected metrics
      </label>
      <p className="muted">
        Only selected metrics are sent. Sending reports also reveals when this server is online.
      </p>
      {mimoriiMetricGroups(available).map(({ group, metrics }) => {
        const all = mimoriiGroupSelected(policy, metrics);
        return (
          <details key={group}>
            <summary>{group}</summary>
            <button type="button" onClick={() => onChange(toggleMimoriiGroup(policy, metrics))}>
              {all ? "Clear" : "Select all"} {group.toLowerCase()}
            </button>
            {metrics.map((metric) => (
              <label className="row" key={metric.key}>
                <input
                  type="checkbox"
                  checked={policy.metrics.includes(metric.key)}
                  onChange={(event) =>
                    onChange(toggleMimoriiMetric(policy, metric.key, event.target.checked))
                  }
                />
                {metric.label}
              </label>
            ))}
          </details>
        );
      })}
    </fieldset>
  );
}
