import type { components } from "@foxytail/contracts";
import { downloadSpaceForecast } from "@foxytail/features";
import { Icon } from "./Icon";

export function DownloadSpace({ space }: { space: components["schemas"]["DownloadSpace"] }) {
  const forecast = downloadSpaceForecast(space);
  return (
    <section
      className="download-space"
      aria-label="Download disk"
      data-short={forecast.short || undefined}
    >
      <div className="download-space-heading">
        <Icon name="disk" />
        <strong>{forecast.spare} spare</strong>
        {forecast.fit && (
          <span className="download-space-fit">
            <Icon name={forecast.short ? "warning" : "check"} />
            {forecast.fit}
          </span>
        )}
      </div>
      <div
        className="download-space-bar"
        role="img"
        aria-label={forecast.segments
          .map((segment) => `${segment.label} ${segment.size}`)
          .join(", ")}
      >
        {forecast.segments
          .filter((segment) => segment.share > 0)
          .map((segment) => (
            <span
              key={segment.key}
              data-segment={segment.key}
              style={{ flexGrow: segment.share }}
            />
          ))}
      </div>
      <ul className="download-space-legend">
        {forecast.segments.map((segment) => (
          <li key={segment.key} data-segment={segment.key}>
            {segment.label}
            <strong>{segment.size}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
