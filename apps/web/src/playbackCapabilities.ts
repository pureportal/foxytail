import type {
  Capabilities,
  FileTracks,
  MoviePlayback,
  MoviePlaybackInput,
} from "@foxytail/contracts";

export type MoviePlaybackResolver = (
  request: () => Promise<MoviePlaybackInput>,
) => Promise<MoviePlayback | null>;

const transcodeOutputCodec = "h264";

export async function capabilities(
  media: HTMLMediaElement,
  source?: FileTracks,
): Promise<{ supported: Capabilities; conversion?: "video" }> {
  const track = source?.tracks.find((track) => track.kind === "video");
  const width = Math.min(3840, Math.max(1920, track?.width ?? 3840));
  const height = Math.min(2160, Math.max(1080, track?.height ?? 2160));
  const tenBit = /p10|p12/.test(track?.pixel_format ?? "");
  const codecs: Record<string, string> = {
    h264: "avc1.640033",
    hevc: tenBit ? "hvc1.2.4.L153.B0" : "hvc1.1.6.L153.B0",
    vp9: tenBit ? "vp09.02.51.10" : "vp09.00.51.08",
    av1: tenBit ? "av01.0.13M.10" : "av01.0.13M.08",
  };
  const supported: string[] = [];
  let hdr = false;
  for (const [name, codec] of Object.entries(codecs)) {
    const contentType = `video/mp4; codecs="${codec}"`;
    if (!media.canPlayType(contentType)) continue;
    const video: VideoConfiguration = {
      contentType,
      width,
      height,
      bitrate: source?.bitrate || (height > 1080 ? 20_000_000 : 4_000_000),
      framerate: track?.frame_rate ?? 30,
    };
    if (navigator.mediaCapabilities) {
      const result = await navigator.mediaCapabilities.decodingInfo({
        type: "media-source",
        video,
      });
      if (!result.supported || (!result.smooth && name !== transcodeOutputCodec)) continue;
    }
    supported.push(name);
    if (
      track?.codec === name &&
      ["smpte2084", "arib-std-b67"].includes(track.color_transfer ?? "") &&
      navigator.mediaCapabilities
    ) {
      const result = await navigator.mediaCapabilities.decodingInfo({
        type: "media-source",
        video: {
          ...video,
          colorGamut: "rec2020",
          transferFunction: track.color_transfer === "smpte2084" ? "pq" : "hlg",
        },
      });
      hdr = result.supported && result.smooth;
    }
  }
  const audio: Record<string, string> = {
    aac: 'audio/mp4; codecs="mp4a.40.2"',
    ac3: 'audio/mp4; codecs="ac-3"',
    eac3: 'audio/mp4; codecs="ec-3"',
    mp3: "audio/mpeg",
    flac: "audio/flac",
    opus: 'audio/ogg; codecs="opus"',
    vorbis: 'audio/ogg; codecs="vorbis"',
    pcm_s16le: "audio/wav",
  };
  const undecodableSource =
    tenBit && track?.codec === "h264" && !media.canPlayType('video/mp4; codecs="avc1.6E0033"');
  return {
    supported: {
      containers: ["mp4", "mp3", "flac", "ogg", "wav", "webm"],
      video_codecs: supported,
      audio_codecs: Object.entries(audio)
        .filter(([, mime]) => media.canPlayType(mime))
        .map(([name]) => name),
      hdr,
      max_bitrate: 0,
      max_width: width,
      max_height: height,
    },
    ...(undecodableSource ? { conversion: "video" as const } : {}),
  };
}
