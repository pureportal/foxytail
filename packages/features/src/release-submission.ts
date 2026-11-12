import type { components } from "@foxytail/contracts";
import { Api, ApiError, request_release_submit } from "@foxytail/sdk";
import { ProviderTask } from "./provider-task.ts";

export class ReleaseSubmission {
  private task: ProviderTask<string>;
  private api: Api;
  private request: string;
  readonly subscribe: ProviderTask<string>["subscribe"];
  readonly getSnapshot: ProviderTask<string>["getSnapshot"];

  constructor(api: Api, request: string, delay?: () => Promise<void>) {
    this.api = api;
    this.request = request;
    this.task = new ProviderTask(
      api,
      (operation) => {
        if (operation.result?.type !== "download_queued" || operation.result.request_id !== request)
          throw new ApiError("invalid_provider_response", 502);
        return operation.result.acquisition_id;
      },
      delay,
    );
    this.subscribe = this.task.subscribe;
    this.getSnapshot = this.task.getSnapshot;
  }

  clear() {
    this.task.clear();
  }
  submit(release: string, input: components["schemas"]["ReleaseTarget"]) {
    return this.task.start(() =>
      request_release_submit(this.api, { id: this.request, release_id: release }, input),
    );
  }
  cancel() {
    return this.task.cancel();
  }
  follow(id: string) {
    return this.task.start(async () => ({ id }));
  }
}
