import type { FileTracks, PlaybackSession } from "@foxytail/contracts";
import { languageName } from "@foxytail/features";
import { Icon } from "./Icon";

const reasons: Record<string, string> = {
  VIDEO_CODEC_UNSUPPORTED: "Video format not supported here",
  AUDIO_CODEC_UNSUPPORTED: "Audio format not supported here",
  HLS_AUDIO_CODEC_UNSUPPORTED: "Audio format not supported for streaming",
  CONTAINER_UNSUPPORTED: "File type not supported here",
  RESOLUTION_LIMIT: "Quality limit",
  BITRATE_LIMIT: "Bitrate limit",
  HDR_OUTPUT_UNAVAILABLE: "HDR not available on this display",
  HDR_TONE_MAPPING: "HDR converted to SDR",
  DOLBY_VISION_REMOVED: "Dolby Vision not supported here",
  AUDIO_TRACK_SELECTION: "Audio track choice",
  VIDEO_TRACK_SELECTION: "Video track choice",
  SUBTITLE_BURN_IN: "Image subtitles rendered into the picture",
  VIDEO_CONVERSION_REQUESTED: "Playback recovery",
  AUDIO_CONVERSION_REQUESTED: "Playback recovery",
};

const modes: Record<string, string> = {
  direct: "Direct",
  remux: "Repackaged",
  "audio-transcode": "Audio converted",
  "video-transcode": "Video converted",
};

function containerName(container: string | undefined) {
  if (!container) return "—";
  if (container.includes("matroska")) return "mkv";
  if (container.includes("mp4")) return "mp4";
  return container.split(",")[0];
}

export type StreamMeasurements = {
  width: number;
  height: number;
  buffered: number;
  dropped: number;
  frames: number;
  bandwidth: number;
};

export function PlayerStats({
  session,
  source,
  measurements,
  onClose,
}: {
  session: PlaybackSession;
  source?: FileTracks;
  measurements: StreamMeasurements;
  onClose: () => void;
}) {
  const plan = session.plan;
  const video = source?.tracks.find((track) => track.index === plan.video_track);
  const audio = source?.tracks.find((track) => track.index === plan.audio_track);
  const hdr = ["smpte2084", "arib-std-b67"].includes(video?.color_transfer ?? "");
  return (
    <section className="player-stats" aria-label="Stream info">
      <header>
        <h2>Stream info</h2>
        <button className="player-icon-button" aria-label="Close stream info" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <dl className="stream-info">
        <dt>Delivery</dt>
        <dd>{modes[plan.mode] ?? plan.mode}</dd>
        <dt>Source</dt>
        <dd>
          {containerName(source?.container)} · {video?.codec || "—"} · {video?.width} ×{" "}
          {video?.height}
          {hdr ? " · HDR" : " · SDR"}
        </dd>
        <dt>Playing</dt>
        <dd>
          {measurements.width} × {measurements.height} · {plan.video_codec}
        </dd>
        <dt>Frame rate</dt>
        <dd>{video?.frame_rate?.toFixed(3) ?? "—"} fps</dd>
        <dt>Audio</dt>
        <dd>
          {languageName(audio?.language) || "Undetermined"} · {audio?.codec} → {plan.audio_codec}
          {audio?.channels ? ` · ${audio.channels} ch` : ""}
        </dd>
        <dt>Source bitrate</dt>
        <dd>{source?.bitrate ? `${(source.bitrate / 1_000_000).toFixed(2)} Mbps` : "—"}</dd>
        <dt>Buffered ahead</dt>
        <dd>{measurements.buffered.toFixed(1)} s</dd>
        {measurements.bandwidth > 0 && Number.isFinite(measurements.bandwidth) && (
          <>
            <dt>Estimated bandwidth</dt>
            <dd>{(measurements.bandwidth / 1_000_000).toFixed(2)} Mbps</dd>
          </>
        )}
        <dt>Dropped frames</dt>
        <dd>
          {measurements.dropped} / {measurements.frames}
        </dd>
        <dt>Session</dt>
        <dd>{session.session_id}</dd>
        {plan.reason_codes.length > 0 && (
          <>
            <dt>Converted for</dt>
            <dd>{plan.reason_codes.map((code) => reasons[code] ?? code).join(", ")}</dd>
          </>
        )}
      </dl>
    </section>
  );
}
