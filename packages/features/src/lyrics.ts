import type { Lyrics, PlaybackSession } from "@foxytail/contracts";
import { playback_lyrics, type Api } from "@foxytail/sdk";
import { message } from "./api-errors.ts";

export type LyricsSession = Pick<PlaybackSession, "session_id" | "file_id" | "source_fingerprint">;
type State = {
  visible: boolean;
  loading: boolean;
  loaded: boolean;
  lyrics: Lyrics | null;
  error: string | null;
};
const empty = (): State => ({
  visible: false,
  loading: false,
  loaded: false,
  lyrics: null,
  error: null,
});

function validate(lyrics: Lyrics, source: LyricsSession) {
  if (
    lyrics.file_id !== source.file_id ||
    lyrics.source_fingerprint !== source.source_fingerprint ||
    !/^[a-f0-9]{64}$/.test(lyrics.fingerprint) ||
    typeof lyrics.timed !== "boolean" ||
    !Array.isArray(lyrics.lines) ||
    !lyrics.lines.length ||
    lyrics.lines.length > 10000
  )
    throw new Error("Lyrics could not be loaded. Refresh them.");
  let previous = 0;
  let length = 0;
  for (const line of lyrics.lines) {
    if (
      typeof line.text !== "string" ||
      line.text.length > 8192 ||
      (lyrics.timed
        ? !Number.isSafeInteger(line.start_ms) ||
          line.start_ms! < previous ||
          line.start_ms! > 86400000
        : line.start_ms !== null)
    )
      throw new Error("Lyrics could not be loaded. Refresh them.");
    previous = line.start_ms ?? 0;
    length += line.text.length;
    if (length > 131072) throw new Error("Lyrics could not be loaded. Refresh them.");
  }
}

export function activeLyrics(lyrics: Lyrics | null, position: number): number[] {
  if (!lyrics?.timed || !Number.isFinite(position) || position < 0) return [];
  let low = 0;
  let high = lyrics.lines.length;
  const time = position * 1000;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (lyrics.lines[middle].start_ms! <= time) low = middle + 1;
    else high = middle;
  }
  if (!low) return [];
  const start = lyrics.lines[low - 1].start_ms;
  let first = low - 1;
  while (first > 0 && lyrics.lines[first - 1].start_ms === start) first--;
  return Array.from({ length: low - first }, (_, index) => first + index);
}

export class LyricsView {
  private api: Api;
  private source: LyricsSession | null = null;
  private state = empty();
  private generation = 0;
  private listeners = new Set<() => void>();

  constructor(api: Api) {
    this.api = api.sessionClient();
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private publish(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }
  hide() {
    this.generation++;
    this.publish(empty());
  }
  async select(source: LyricsSession | null) {
    if (!source) {
      this.detach();
      return;
    }
    if (
      this.source?.session_id === source?.session_id &&
      this.source?.file_id === source?.file_id &&
      this.source?.source_fingerprint === source?.source_fingerprint
    )
      return;
    const visible = this.state.visible && source !== null;
    this.generation++;
    this.source = source ? { ...source } : null;
    this.publish({ visible, loading: visible, loaded: false, lyrics: null, error: null });
    if (visible) await this.show();
  }
  detach() {
    this.generation++;
    this.source = null;
    this.publish({ loading: false, loaded: false, lyrics: null, error: null });
  }
  clear() {
    this.hide();
    this.source = null;
  }
  async show() {
    const source = this.source;
    if (!source) return;
    const generation = ++this.generation;
    this.publish({ visible: true, loading: true, loaded: false, lyrics: null, error: null });
    try {
      const lyrics = await playback_lyrics(this.api, { id: source.session_id });
      if (generation !== this.generation) return;
      if (lyrics) validate(lyrics, source);
      this.publish({ lyrics, loaded: true });
    } catch (error) {
      if (generation === this.generation) this.publish({ error: message(error) });
    } finally {
      if (generation === this.generation) {
        this.publish({ loading: false });
      }
    }
  }
}
