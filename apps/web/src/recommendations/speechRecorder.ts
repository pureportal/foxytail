import { ApiError } from "@foxytail/sdk";
import {
  speechMaxSeconds,
  speechMinimumSeconds,
  speechQuietStartSeconds,
  speechSampleRate,
  speechSilenceSeconds,
  speechVoiceLevel,
  type SpeechRecorder,
} from "@foxytail/features";

const TICK_MS = 50;

export function speechRecordingSupported() {
  return (
    window.isSecureContext &&
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    typeof MediaRecorder !== "undefined" &&
    typeof AudioContext !== "undefined"
  );
}

function wav(samples: Float32Array) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (offset: number, value: string) =>
    [...value].forEach((character, index) =>
      view.setUint8(offset + index, character.charCodeAt(0)),
    );
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, speechSampleRate, true);
  view.setUint32(28, speechSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) =>
    view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true),
  );
  return new Blob([view.buffer], { type: "audio/wav" });
}

async function resample(recorded: Blob) {
  const decoder = new AudioContext();
  try {
    const decoded = await decoder
      .decodeAudioData(await recorded.arrayBuffer())
      .catch(() => Promise.reject(new ApiError("speech_invalid", 400)));
    const seconds = Math.min(Math.max(decoded.duration, speechMinimumSeconds), speechMaxSeconds);
    const offline = new OfflineAudioContext(
      1,
      Math.ceil(seconds * speechSampleRate),
      speechSampleRate,
    );
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    return wav((await offline.startRendering()).getChannelData(0));
  } finally {
    void decoder.close();
  }
}

function microphoneError(error: unknown) {
  if (error instanceof DOMException && error.name === "NotAllowedError")
    return new Error("Allow microphone access to use voice input.");
  if (error instanceof DOMException && error.name === "NotFoundError")
    return new Error("No microphone was found.");
  return new Error("The microphone could not be started.");
}

export function webSpeechRecorder(level: (value: number) => void): SpeechRecorder {
  return async (ended) => {
    const stream = await navigator.mediaDevices
      .getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      .catch((error: unknown) => {
        throw microphoneError(error);
      });
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    context.createMediaStreamSource(stream).connect(analyser);
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.addEventListener("dataavailable", (event) => chunks.push(event.data));
    const stopped = new Promise<void>((resolve) =>
      recorder.addEventListener("stop", () => resolve(), { once: true }),
    );
    const frame = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let heard = false;
    let finished = false;
    let lastVoice = started;
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(frame);
      const rms = Math.sqrt(frame.reduce((sum, sample) => sum + sample * sample, 0) / frame.length);
      level(Math.min(1, rms / 0.2));
      const now = performance.now();
      if (rms >= speechVoiceLevel) {
        heard = true;
        lastVoice = now;
      }
      const elapsed = (now - started) / 1000;
      const quiet = (now - lastVoice) / 1000;
      if (
        !finished &&
        (elapsed >= speechMaxSeconds ||
          (heard && quiet >= speechSilenceSeconds) ||
          (!heard && elapsed >= speechQuietStartSeconds))
      ) {
        finished = true;
        ended();
      }
    }, TICK_MS);
    const release = () => {
      window.clearInterval(timer);
      level(0);
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    };
    recorder.start();
    return {
      async stop() {
        if (recorder.state !== "inactive") recorder.stop();
        await stopped;
        release();
        return resample(new Blob(chunks, { type: recorder.mimeType }));
      },
      cancel() {
        if (recorder.state !== "inactive") recorder.stop();
        release();
      },
    };
  };
}
