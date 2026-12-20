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
        return result.downloadId;
      },
      { timeout: 45000 },
    )
    .toMatch(/^[a-f0-9-]{36}$/);
  if (!result?.downloadId) throw new Error("The downloader did not return a tracked identifier");
  return result;
}
