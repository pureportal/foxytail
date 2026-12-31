import {
  mimoriiGroupSelected,
  mimoriiMetricGroups,
  toggleMimoriiGroup,
  toggleMimoriiMetric,
} from "@foxytail/features";
import { SwitchRow } from "./SwitchRow";
import "./monitoring.css";

export type MetricDefinition = { key: string; label: string; group: string };
export type ReportingPolicy = { enabled: boolean; reportProblems: boolean; metrics: string[] };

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
    <fieldset className="monitoring-reports" disabled={disabled}>
      <div className="setting-rows">
        <SwitchRow
          label="Send reports"
          detail="Also reveals when this server is online"
          checked={policy.enabled}
          onChange={(enabled) => onChange({ ...policy, enabled })}
        />
        <SwitchRow
          label="Alert on problems in selected metrics"
          checked={policy.reportProblems}
          onChange={(reportProblems) => onChange({ ...policy, reportProblems })}
        />
      </div>
      <h4>Metrics</h4>
      <div className="setting-rows">
        {mimoriiMetricGroups(available).map(({ group, metrics }) => {
          const chosen = metrics.filter((metric) => policy.metrics.includes(metric.key)).length;
          return (
            <details key={group} className="monitoring-group">
              <summary>
                <span>{group}</span>
                <span className="muted">
                  {chosen} of {metrics.length}
                </span>
              </summary>
              <div>
                {metrics.map((metric) => (
                  <label key={metric.key}>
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
                <button type="button" onClick={() => onChange(toggleMimoriiGroup(policy, metrics))}>
                  {mimoriiGroupSelected(policy, metrics) ? "Clear" : "Select all"}{" "}
                  {group.toLowerCase()}
                </button>
              </div>
            </details>
          );
        })}
      </div>
    </fieldset>
  );
}
