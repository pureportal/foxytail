import { invoke } from "./native";
import type { DeviceCredentialVault } from "@foxytail/sdk";

export function windowsDeviceVault(serverId: string, origin: string): DeviceCredentialVault {
  return {
    read: () => invoke<string | null>("read_credential", { serverId, origin }),
    replace: (expected, token) =>
      invoke<boolean>("replace_credential", { serverId, origin, expected, token }),
  };
}
