import { speech_warmup, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { message } from "./api-errors.ts";
import { formatBytes } from "./request-progress.ts";

export type SpeechStatus = components["schemas"]["SpeechStatus"];
type Transcription = components["schemas"]["Transcription"];

export const speechSampleRate = 16_000;
export const speechMaxSeconds = 30;
export const speechMinimumSeconds = 0.5;
export const speechSilenceSeconds = 1.5;
export const speechQuietStartSeconds = 8;
export const speechVoiceLevel = 0.02;

export function speechEnabled(status: SpeechStatus) {
  return status.state === "ready" || status.state === "downloading";
}

export function speechStatusLabel(status: SpeechStatus) {
  if (status.state === "downloading")
    return `Downloading ${Math.round((status.progress ?? 0) * 100)}%`;
  if (status.state === "failed") return "Download failed";
  return null;
}

export function speechDownloadNotice(status: SpeechStatus) {
  return `Voice input downloads a ${formatBytes(status.download_size)} speech model to the server.`;
}

export const speechRemovalNotice = "The speech model will be deleted from the server.";

export async function transcribeSpeech(api: Api, wav: Blob) {
  return (
    await api.sendBytes<Transcription>("/api/v1/speech/transcriptions", wav, undefined, "POST")
  ).text;
}

export type SpeechRecording = {
  stop(): Promise<Blob>;
  cancel(): void;
};

export type SpeechRecorder = (ended: () => void) => Promise<SpeechRecording>;

export type DictationState =
  | { phase: "idle"; error: string | null }
  | { phase: "listening" }
  | { phase: "transcribing" };

export class Dictation {
  private state: DictationState = { phase: "idle", error: null };
  private listeners = new Set<() => void>();
  private recording: SpeechRecording | null = null;
  private generation = 0;
  private api: Api;
  private record: SpeechRecorder;
  private heard: (text: string) => void;

  constructor(api: Api, record: SpeechRecorder, heard: (text: string) => void) {
    this.api = api;
    this.record = record;
    this.heard = heard;
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(state: DictationState) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }

  toggle() {
    if (this.state.phase === "idle") void this.start();
    else if (this.state.phase === "listening") {
      if (this.recording) void this.finish();
      else this.cancel();
    }
  }

  private async start() {
    const generation = ++this.generation;
    this.publish({ phase: "listening" });
    void speech_warmup(this.api).catch(() => undefined);
    try {
      const recording = await this.record(() => void this.finish());
      if (generation !== this.generation) return recording.cancel();
      this.recording = recording;
    } catch (error) {
      if (generation === this.generation) this.publish({ phase: "idle", error: message(error) });
    }
  }

  private async finish() {
    const recording = this.recording;
    if (!recording || this.state.phase !== "listening") return;
    this.recording = null;
    const generation = this.generation;
    this.publish({ phase: "transcribing" });
    try {
      const text = await transcribeSpeech(this.api, await recording.stop());
      if (generation !== this.generation) return;
      this.publish({ phase: "idle", error: null });
      this.heard(text);
    } catch (error) {
      if (generation === this.generation) this.publish({ phase: "idle", error: message(error) });
    }
  }

  cancel() {
    this.generation++;
    this.recording?.cancel();
    this.recording = null;
    if (this.state.phase !== "idle" || this.state.error)
      this.publish({ phase: "idle", error: null });
  }
}
