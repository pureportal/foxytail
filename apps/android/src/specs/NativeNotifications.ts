import type { TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";
export interface Spec extends TurboModule {
  choice(): Promise<string | null>;
  choose(enabled: boolean): Promise<void>;
  watch(serverId: string, origin: string, sessionId: string, profileId: string): Promise<void>;
  clear(): Promise<void>;
  takeOpened(): Promise<string | null>;
}
export default TurboModuleRegistry.getEnforcing<Spec>("FoxytailNotifications");
