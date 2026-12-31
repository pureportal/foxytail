export interface PlaybackSnapshot {
  session_id: string;
  position: number;
  duration: number | null;
  buffered_position: number;
  state: "idle" | "buffering" | "ready" | "ended";
  playing: boolean;
  error_code: string | null;
}

export interface VideoSnapshot {
  id: string;
  busy: boolean;
  playback: PlaybackSnapshot;
}
export interface MusicSnapshot {
  id: string;
  source: { session_id: string; item_id: string; file_id: string; source_fingerprint: string };
  playback: PlaybackSnapshot;
  sleep: { minutes: number; remaining_ms: number };
}
export function musicFailure(text: string): { id: string; code: string } | null {
  const value: unknown = JSON.parse(text);
  if (
    !value ||
    typeof value !== "object" ||
    !("active" in value) ||
    value.active !== false ||
    !("playback_id" in value) ||
    !("error_code" in value) ||
    typeof value.error_code !== "string"
  )
    return null;
  return { id: nativePlaybackId(value.playback_id), code: value.error_code };
}

export function musicPlaybackSnapshot(text: string): MusicSnapshot | null {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || !("active" in value))
    throw new Error("Playback state is unavailable.");
  if (value.active === false) return null;
  if (
    value.active !== true ||
    !("playback_id" in value) ||
    !("item_id" in value) ||
    !("file_id" in value) ||
    !("source_fingerprint" in value) ||
    !("playback" in value) ||
    !value.playback ||
    typeof value.playback !== "object" ||
    !("session_id" in value.playback) ||
    typeof value.source_fingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.source_fingerprint)
  )
    throw new Error("Playback state is unavailable.");
  if (
    !("sleep_minutes" in value) ||
    !("sleep_remaining_ms" in value) ||
    typeof value.sleep_minutes !== "number" ||
    !Number.isInteger(value.sleep_minutes) ||
    value.sleep_minutes < 0 ||
    value.sleep_minutes > 180 ||
    typeof value.sleep_remaining_ms !== "number" ||
    !Number.isInteger(value.sleep_remaining_ms) ||
    value.sleep_remaining_ms < 0 ||
    value.sleep_remaining_ms > value.sleep_minutes * 60000 ||
    (value.sleep_minutes === 0) !== (value.sleep_remaining_ms === 0)
  )
    throw new Error("Playback state is unavailable.");
  const session_id = nativePlaybackId(value.playback.session_id);
  return {
    id: nativePlaybackId(value.playback_id),
    source: {
      session_id,
      item_id: nativePlaybackId(value.item_id),
      file_id: nativePlaybackId(value.file_id),
      source_fingerprint: value.source_fingerprint,
    },
    playback: playbackSnapshot(JSON.stringify(value.playback), session_id),
    sleep: { minutes: value.sleep_minutes, remaining_ms: value.sleep_remaining_ms },
  };
}

export function nativePlaybackId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
  )
    throw new Error("Playback state is unavailable.");
  return value;
}

export function videoSnapshot(text: string): VideoSnapshot | null {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || !("active" in value))
    throw new Error("Playback state is unavailable.");
  if (value.active === false) return null;
  if (
    value.active !== true ||
    !("busy" in value) ||
    typeof value.busy !== "boolean" ||
    !("playback_id" in value) ||
    !("session_id" in value)
  )
    throw new Error("Playback state is unavailable.");
  const id = nativePlaybackId(value.playback_id);
  const sessionId = nativePlaybackId(value.session_id);
  return { id, busy: value.busy, playback: playbackSnapshot(text, sessionId) };
}

export function playbackSnapshot(text: string, session: string): PlaybackSnapshot {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object") throw new Error("Playback state is unavailable.");
  const snapshot = value as PlaybackSnapshot;
  if (snapshot.session_id !== session) throw new Error("Playback session changed.");
  if (
    !Number.isFinite(snapshot.position) ||
    snapshot.position < 0 ||
    !Number.isFinite(snapshot.buffered_position) ||
    snapshot.buffered_position < 0 ||
    (snapshot.duration !== null &&
      (!Number.isFinite(snapshot.duration) || snapshot.duration < 0)) ||
    !["idle", "buffering", "ready", "ended"].includes(snapshot.state) ||
    typeof snapshot.playing !== "boolean" ||
    (snapshot.error_code !== null &&
      (typeof snapshot.error_code !== "string" || !/^[A-Z0-9_]{1,100}$/.test(snapshot.error_code)))
  )
    throw new Error("Playback state is unavailable.");
  return {
    session_id: snapshot.session_id,
    position: snapshot.position,
    duration: snapshot.duration,
    buffered_position: snapshot.buffered_position,
    state: snapshot.state,
    playing: snapshot.playing,
    error_code: snapshot.error_code,
  };
}
