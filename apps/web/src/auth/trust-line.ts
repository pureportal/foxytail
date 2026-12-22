import type { components } from "@foxytail/contracts";

export type Trust = components["schemas"]["Trust"];

export function trustLine(trust: Trust): string {
  if (trust.kind === "verified") return `Sends you back to ${trust.domain}`;
  if (trust.kind === "desktop") return "Desktop app on this device";
  return `Unverified app · sends you back to ${trust.redirectHost}`;
}
