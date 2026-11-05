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
  const groups = [...new Set(available.map((metric) => metric.group))];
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
      {groups.map((group) => {
        const metrics = available.filter((metric) => metric.group === group);
        const all = metrics.every((metric) => policy.metrics.includes(metric.key));
        return (
          <details key={group}>
            <summary>{group}</summary>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...policy,
                  metrics: all
                    ? policy.metrics.filter((key) => !metrics.some((metric) => metric.key === key))
                    : [...new Set([...policy.metrics, ...metrics.map((metric) => metric.key)])],
                })
              }
            >
              {all ? "Clear" : "Select all"} {group.toLowerCase()}
            </button>
            {metrics.map((metric) => (
              <label className="row" key={metric.key}>
                <input
                  type="checkbox"
                  checked={policy.metrics.includes(metric.key)}
                  onChange={(event) =>
                    onChange({
                      ...policy,
                      metrics: event.target.checked
                        ? [...policy.metrics, metric.key]
                        : policy.metrics.filter((key) => key !== metric.key),
                    })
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
