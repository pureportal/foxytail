import type { MediaRequest } from "@foxytail/contracts";

const settledStatuses = new Set(["available", "cancelled", "rejected"]);

export function requestSettled(request: MediaRequest) {
  return settledStatuses.has(request.status);
}
