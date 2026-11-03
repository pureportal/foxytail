import type { components } from "@foxytail/contracts";
import { Api, ApiError, metadata_refresh } from "@foxytail/sdk";
import { ProviderTask } from "./provider-task.ts";

export class MetadataRefresh {
  private task: ProviderTask<boolean>;
  private api: Api;
  private item: string;
  readonly subscribe: ProviderTask<boolean>["subscribe"];
  readonly getSnapshot: ProviderTask<boolean>["getSnapshot"];

  constructor(api: Api, item: string, delay?: () => Promise<void>) {
    this.api = api;
    this.item = item;
    this.task = new ProviderTask(
      api,
      (operation) => {
        if (operation.result?.type !== "metadata_refreshed" || operation.result.item_id !== item)
          throw new ApiError("invalid_provider_response", 502);
        return true;
      },
      delay,
    );
    this.subscribe = this.task.subscribe;
    this.getSnapshot = this.task.getSnapshot;
  }
  clear() {
    this.task.clear();
  }
  async refresh(input: components["schemas"]["Refresh"]): Promise<boolean> {
    return (
      (await this.task.start(() => metadata_refresh(this.api, { id: this.item }, input))) ?? false
    );
  }
  async cancel(): Promise<boolean> {
    return (await this.task.cancel()) ?? false;
  }
}
