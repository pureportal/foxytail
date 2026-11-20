import type { ActiveStream, ServerLoad } from "@foxytail/contracts";

export type StreamHint = { code: string; label: string; detail: string | null };

const STALE_TELEMETRY_MS = 60_000;

export function formatBitrate(bitsPerSecond: number) {
  if (bitsPerSecond >= 1_000_000) return `${(bitsPerSecond / 1_000_000).toFixed(1)} Mbit/s`;
  return `${Math.round(bitsPerSecond / 1000)} kbit/s`;
}

function percent(value: number) {
  return `${Math.round(value * 100)}%`;
}

export function serverHints(server: ServerLoad): StreamHint[] {
  const hints: StreamHint[] = [];
  if (server.cpu != null && server.cpu >= 0.9)
    hints.push({ code: "server_cpu_busy", label: "Server CPU busy", detail: percent(server.cpu) });
  if (
    server.memory_used != null &&
    server.memory_total &&
    server.memory_used / server.memory_total >= 0.95
  )
    hints.push({
      code: "server_memory_full",
      label: "Server memory almost full",
      detail: percent(server.memory_used / server.memory_total),
    });
  return hints;
}

export function streamHints(
  stream: ActiveStream,
  server: ServerLoad,
  now = Date.now(),
): StreamHint[] {
  const hints: StreamHint[] = [];
  const telemetry = stream.telemetry;
  const stale =
    !stream.telemetry_at || now - new Date(stream.telemetry_at).getTime() > STALE_TELEMETRY_MS;
  const playing = Boolean(telemetry && !telemetry.paused);
  const encoding = stream.encoding;
  const converting = encoding?.state === "building" && encoding.speed != null;
  const lead =
    encoding?.encoded_until != null ? encoding.encoded_until - stream.record.position : null;
  const serverSlow = converting && encoding!.speed! < 0.95 && (lead === null || lead < 60);
  if (serverSlow)
    hints.push({
      code: "server_too_slow",
      label:
        server.cpu != null && server.cpu >= 0.9
          ? "Server CPU too slow"
          : "Server converts too slowly",
      detail: `Converting at ${encoding!.speed!.toFixed(2)}× real time`,
    });
  if (stale) {
    hints.push({ code: "no_device_stats", label: "No stats from this device", detail: null });
    return hints;
  }
  const report = telemetry!;
  const networkLow =
    report.bandwidth != null && report.bitrate != null && report.bandwidth < report.bitrate * 1.2;
  if (networkLow)
    hints.push({
      code: "network_too_slow",
      label: "Network bandwidth too low",
      detail: `${formatBitrate(report.bandwidth!)} available, ${formatBitrate(report.bitrate!)} needed`,
    });
  if (report.latency_ms != null && report.latency_ms >= 1000)
    hints.push({
      code: "server_slow_response",
      label: "Server slow to respond",
      detail: `${Math.round(report.latency_ms)} ms per request`,
    });
  const frames = report.frames ?? 0;
  const dropped = report.dropped_frames ?? 0;
  if (frames >= 50 && dropped / frames >= 0.05)
    hints.push({
      code: "device_dropping_frames",
      label:
        report.decoder === "software"
          ? "Device decodes in software and drops frames"
          : "Device drops frames",
      detail: `${percent(dropped / frames)} of frames dropped`,
    });
  if (report.cpu != null && report.cpu >= 0.85)
    hints.push({ code: "device_cpu_busy", label: "Device CPU busy", detail: percent(report.cpu) });
  const explained = serverSlow || networkLow;
  if (playing && (report.stalls ?? 0) > 0 && !explained)
    hints.push({
      code: "buffering",
      label: "Buffering",
      detail: `${(report.stall_seconds ?? 0).toFixed(1)} s waiting in the last report`,
    });
  else if (playing && report.buffer_seconds != null && report.buffer_seconds < 2 && !explained)
    hints.push({
      code: "buffer_low",
      label: "Buffer almost empty",
      detail: `${report.buffer_seconds.toFixed(1)} s buffered`,
    });
  return hints;
}

export function streamLabel(mode: string) {
  if (mode === "direct") return "Direct play";
  if (mode === "video-transcode") return "Converting video";
  return "Converting audio";
}

export function deviceClientLabel(player: string | null | undefined) {
  if (player === "shaka") return "Web player";
  if (player === "exoplayer") return "Android player";
  if (player === "html") return "Browser player";
  return null;
}
