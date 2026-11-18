import type { TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";
export interface Spec extends TurboModule {
  available(): Promise<boolean>;
  start(
    maxSeconds: number,
    minimumSeconds: number,
    silenceSeconds: number,
    quietStartSeconds: number,
    voiceLevel: number,
  ): Promise<void>;
  stop(): Promise<string>;
  cancel(): Promise<void>;
}
export default TurboModuleRegistry.getEnforcing<Spec>("FoxytailSpeech");
