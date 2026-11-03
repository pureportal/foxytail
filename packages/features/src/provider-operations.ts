import type { ProviderOperation } from "@foxytail/contracts";
import { Api, ApiError, provider_operation } from "@foxytail/sdk";

export async function waitForProviderOperation(
  api: Api,
  id: string,
  current: () => boolean,
  delay: () => Promise<void>,
): Promise<ProviderOperation | null> {
  while (current()) {
    const result = await provider_operation(api, { id });
    if (!current()) return null;
    if (result.state === "ready") return result;
    if (result.state === "failed")
      throw new ApiError(result.error_code ?? "provider_operation_failed", 502);
    if (result.state === "cancelled") return null;
    await delay();
  }
  return null;
}
