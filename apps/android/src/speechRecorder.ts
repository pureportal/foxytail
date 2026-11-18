import { DeviceEventEmitter, PermissionsAndroid } from "react-native";
import {
  speechMaxSeconds,
  speechMinimumSeconds,
  speechQuietStartSeconds,
  speechSilenceSeconds,
  speechVoiceLevel,
  type SpeechRecorder,
} from "@foxytail/features";
import Speech from "./specs/NativeSpeech";

async function allowMicrophone() {
  const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(permission)) return;
  if ((await PermissionsAndroid.request(permission)) !== PermissionsAndroid.RESULTS.GRANTED)
    throw new Error("Allow microphone access to use voice input.");
}

export function nativeSpeechRecorder(level: (value: number) => void): SpeechRecorder {
  return async (ended) => {
    await allowMicrophone();
    const levels = DeviceEventEmitter.addListener("foxytailSpeechLevel", (value: number) =>
      level(value),
    );
    const endings = DeviceEventEmitter.addListener("foxytailSpeechEnded", () => ended());
    const release = () => {
      levels.remove();
      endings.remove();
      level(0);
    };
    try {
      await Speech.start(
        speechMaxSeconds,
        speechMinimumSeconds,
        speechSilenceSeconds,
        speechQuietStartSeconds,
        speechVoiceLevel,
      );
    } catch (error) {
      release();
      throw error;
    }
    return {
      async stop() {
        release();
        return (await fetch(await Speech.stop())).blob();
      },
      cancel() {
        release();
        void Speech.cancel();
      },
    };
  };
}
