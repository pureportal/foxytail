import type { Job } from "@foxytail/contracts";
import { Api, ApiError, get_job } from "@foxytail/sdk";

export async function waitForProviderOperation(
  api: Api,
  id: string,
  current: () => boolean,
  delay: () => Promise<void>,
): Promise<Job | null> {
  while (current()) {
    const result = await get_job(api, { id });
    if (!current()) return null;
    if (result.status === "completed") return result;
    if (result.status === "failed")
      throw new ApiError(result.error?.reason ?? "provider_operation_failed", 502);
    if (result.status === "cancelled") return null;
    await delay();
  }
  return null;
}
