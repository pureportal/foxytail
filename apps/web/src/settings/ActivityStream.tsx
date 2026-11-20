import type { ActiveStream, ServerLoad } from "@foxytail/contracts";
import {
  deviceClientLabel,
  formatBitrate,
  trackDuration,
  streamHints,
  streamLabel,
} from "@foxytail/features";
import { Icon } from "../Icon";

function resolution(width?: number | null, height?: number | null) {
  return width && height ? `${width}×${height}` : null;
}

function fact(label: string, value: string | null) {
  return value ? { label, value } : null;
}

export function ActivityStream({ stream, server }: { stream: ActiveStream; server: ServerLoad }) {
  const { record, output, encoding, telemetry } = stream;
  const hints = streamHints(stream, server);
  const progress = record.duration ? Math.min(1, record.position / record.duration) : 0;
  const lead =
    encoding?.state === "building" && encoding.encoded_until != null
      ? encoding.encoded_until - record.position
      : null;
  const totalDropped = record.frames ? record.dropped_frames / record.frames : null;
  const facts = [
    fact("Player", deviceClientLabel(telemetry?.player)),
    fact("Picture", resolution(telemetry?.width, telemetry?.height)),
    fact(
      "Output",
      record.mode === "direct"
        ? null
        : [resolution(output.width, output.height), formatBitrate(output.video_bitrate)]
            .filter(Boolean)
            .join(" · "),
    ),
    fact(
      "Conversion",
      encoding?.state === "building" && encoding.speed != null
        ? [
            `${encoding.speed.toFixed(2)}×`,
            encoding.fps != null ? `${Math.round(encoding.fps)} fps` : null,
            lead != null ? `${trackDuration(Math.max(0, lead))} ahead` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : encoding?.state === "ready"
          ? "Finished"
          : null,
    ),
    fact("Bandwidth", telemetry?.bandwidth != null ? formatBitrate(telemetry.bandwidth) : null),
    fact("Stream", telemetry?.bitrate != null ? formatBitrate(telemetry.bitrate) : null),
    fact(
      "Buffer",
      telemetry?.buffer_seconds != null ? `${telemetry.buffer_seconds.toFixed(1)} s` : null,
    ),
    fact(
      "Request latency",
      telemetry?.latency_ms != null ? `${Math.round(telemetry.latency_ms)} ms` : null,
    ),
    fact(
      "Startup",
      telemetry?.startup_ms != null ? `${(telemetry.startup_ms / 1000).toFixed(1)} s` : null,
    ),
    fact(
      "Decoder",
      telemetry?.decoder === "hardware"
        ? "Hardware"
        : telemetry?.decoder === "software"
          ? "Software"
          : null,
    ),
    fact("Device CPU", telemetry?.cpu != null ? `${Math.round(telemetry.cpu * 100)}%` : null),
    fact(
      "Waiting",
      record.stalls ? `${record.stalls}× · ${record.stall_seconds.toFixed(1)} s` : null,
    ),
    fact(
      "Dropped frames",
      totalDropped != null && record.dropped_frames
        ? `${record.dropped_frames} (${(totalDropped * 100).toFixed(1)}%)`
        : null,
    ),
  ].filter((entry) => entry !== null);
  return (
    <li className="activity-stream" data-problem={hints.length > 0 || undefined}>
      <header>
        <div>
          <h3>{record.title}</h3>
          {record.context && <p>{record.context}</p>}
        </div>
        <span className="activity-state">
          <Icon name={telemetry?.paused ? "pause" : "play"} />
          {telemetry?.paused ? "Paused" : streamLabel(record.mode)}
        </span>
      </header>
      <p className="activity-who">
        <Icon name="users" />
        {record.viewers.join(", ")}
        <span>·</span>
        <Icon name="devices" />
        {record.device_name}
      </p>
      <div className="activity-progress">
        <progress max={1} value={progress} aria-label="Position" />
        <span>
          {trackDuration(record.position)}
          {record.duration ? ` / ${trackDuration(record.duration)}` : ""}
        </span>
      </div>
      {hints.length > 0 && (
        <ul className="activity-hints">
          {hints.map((hint) => (
            <li key={hint.code}>
              <Icon name="warning" />
              <strong>{hint.label}</strong>
              {hint.detail && <span>{hint.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      {facts.length > 0 && (
        <dl className="activity-facts">
          {facts.map((entry) => (
            <div key={entry.label}>
              <dt>{entry.label}</dt>
              <dd>{entry.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}
