import type shaka from "shaka-player";
import type { ClientTelemetry } from "@foxytail/contracts";

function bufferedAhead(media: HTMLMediaElement) {
  for (let index = 0; index < media.buffered.length; index++) {
    if (
      media.buffered.start(index) <= media.currentTime &&
      media.buffered.end(index) >= media.currentTime
    )
      return media.buffered.end(index) - media.currentTime;
  }
  return 0;
}

function playbackQuality(media: HTMLMediaElement) {
  if (!(media instanceof HTMLVideoElement) || !media.getVideoPlaybackQuality) return null;
  const quality = media.getVideoPlaybackQuality();
  return { frames: quality.totalVideoFrames, dropped: quality.droppedVideoFrames };
}

export class PlaybackTelemetry {
  private readonly listeners = new AbortController();
  private readonly observer: PerformanceObserver | null = null;
  private readonly startedAt = performance.now();
  private startup: number | null = null;
  private startupReported = false;
  private stalls = 0;
  private stallMs = 0;
  private stallStartedAt: number | null = null;
  private frames = 0;
  private dropped = 0;
  private latencies: number[] = [];
  private decoder: string | null = null;

  constructor(
    private readonly media: HTMLMediaElement,
    private readonly adaptive: shaka.Player | null,
    session: string,
  ) {
    const signal = this.listeners.signal;
    media.addEventListener(
      "playing",
      () => {
        this.startup ??= performance.now() - this.startedAt;
        this.endStall();
      },
      { signal },
    );
    media.addEventListener(
      "waiting",
      () => {
        if (this.startup === null || media.seeking || media.paused || this.stallStartedAt !== null)
          return;
        this.stalls++;
        this.stallStartedAt = performance.now();
      },
      { signal },
    );
    media.addEventListener(
      "seeking",
      () => {
        if (this.stallStartedAt === null) return;
        this.stalls = Math.max(0, this.stalls - 1);
        this.stallStartedAt = null;
      },
      { signal },
    );
    const quality = playbackQuality(media);
    if (quality) {
      this.frames = quality.frames;
      this.dropped = quality.dropped;
    }
    const path = `/playback/sessions/${session}/`;
    if (typeof PerformanceObserver !== "undefined") {
      this.observer = new PerformanceObserver((entries) => {
        for (const entry of entries.getEntries() as PerformanceResourceTiming[]) {
          const latency = entry.responseStart - entry.requestStart;
          if (entry.name.includes(path) && entry.requestStart > 0 && latency > 0)
            this.latencies.push(latency);
        }
      });
      this.observer.observe({ type: "resource" });
    }
    void this.detectDecoder();
  }

  private endStall() {
    if (this.stallStartedAt === null) return;
    this.stallMs += performance.now() - this.stallStartedAt;
    this.stallStartedAt = null;
  }

  private async detectDecoder() {
    const track = this.adaptive?.getVariantTracks().find((variant) => variant.active);
    if (!track?.videoCodec || !navigator.mediaCapabilities) return;
    const info = await navigator.mediaCapabilities.decodingInfo({
      type: "media-source",
      video: {
        contentType: `video/mp4; codecs="${track.videoCodec}"`,
        width: track.width ?? 1920,
        height: track.height ?? 1080,
        bitrate: track.videoBandwidth ?? track.bandwidth,
        framerate: track.frameRate ?? 24,
      },
    });
    if (info.supported) this.decoder = info.powerEfficient ? "hardware" : "software";
  }

  report(): ClientTelemetry {
    const now = performance.now();
    if (this.stallStartedAt !== null) {
      this.stallMs += now - this.stallStartedAt;
      this.stallStartedAt = now;
    }
    const quality = playbackQuality(this.media);
    const frames = quality ? Math.max(0, quality.frames - this.frames) : 0;
    const dropped = quality ? Math.max(0, quality.dropped - this.dropped) : 0;
    if (quality) {
      this.frames = quality.frames;
      this.dropped = quality.dropped;
    }
    const stats = this.adaptive?.getStats();
    const video = this.media instanceof HTMLVideoElement ? this.media : null;
    const latency = this.latencies.length
      ? this.latencies.reduce((sum, value) => sum + value, 0) / this.latencies.length
      : null;
    const report: ClientTelemetry = {
      paused: this.media.paused,
      stalls: this.stalls,
      stall_seconds: this.stallMs / 1000,
      frames,
      dropped_frames: dropped,
      buffer_seconds: bufferedAhead(this.media),
      bandwidth:
        stats && Number.isFinite(stats.estimatedBandwidth) ? stats.estimatedBandwidth : null,
      bitrate:
        stats && Number.isFinite(stats.streamBandwidth) && stats.streamBandwidth > 0
          ? stats.streamBandwidth
          : null,
      width: video?.videoWidth || null,
      height: video?.videoHeight || null,
      decoder: this.decoder,
      player: this.adaptive ? "shaka" : "html",
      startup_ms: this.startupReported ? null : this.startup,
      latency_ms: latency,
      cpu: null,
    };
    if (this.startup !== null) this.startupReported = true;
    this.stalls = 0;
    this.stallMs = 0;
    this.latencies = [];
    return report;
  }

  dispose() {
    this.listeners.abort();
    this.observer?.disconnect();
  }
}
