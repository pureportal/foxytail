import { expect, type APIRequestContext } from "@playwright/test";
import type { components } from "@foxytail/contracts";

type SubmissionStatus = components["schemas"]["SubmissionStatus"];

export async function submittedDownload(request: APIRequestContext, id: string) {
  let result: SubmissionStatus | undefined;
  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/v1/acquisitions/${id}/submission`);
        expect(response.status()).toBe(200);
        result = (await response.json()) as SubmissionStatus;
        return result.download_id;
      },
      { timeout: 45000 },
    )
    .toMatch(/^[a-f0-9-]{36}$/);
  if (!result?.download_id) throw new Error("The downloader did not return a tracked identifier");
  return { ...result, download_id: result.download_id };
}

export async function queuedRelease(request: APIRequestContext, id: string) {
  let result: components["schemas"]["ProviderOperation"] | undefined;
  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/v1/provider-operations/${id}`);
        expect(response.status()).toBe(200);
        result = (await response.json()) as components["schemas"]["ProviderOperation"];
        return result.state;
      },
      { timeout: 45000 },
    )
    .toBe("ready");
  if (result?.result?.type !== "download_queued")
    throw new Error(`Unexpected release submission result: ${result?.error_code ?? result?.state}`);
  return result.result.acquisition_id;
}
