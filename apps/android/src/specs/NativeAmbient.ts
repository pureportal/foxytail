import type { TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";
export interface Spec extends TurboModule {
  settings(): Promise<string>;
  configure(settings: string, zones: string): Promise<void>;
  capturing(): Promise<boolean>;
  requestScreenCapture(): Promise<boolean>;
  discover(): Promise<string>;
  inspect(host: string): Promise<string>;
  paint(controllerId: string, runs: number[][]): void;
  test(): Promise<void>;
}
export default TurboModuleRegistry.getEnforcing<Spec>("FoxytailAmbient");
