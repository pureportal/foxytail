import type { components } from "@foxytail/contracts";
import { Api, ApiError, find_releases, find_more_releases } from "@foxytail/sdk";
import { ProviderTask } from "./provider-task.ts";

type SearchResult = components["schemas"]["ReleaseSearchResult"];

export class ReleaseSearch {
  private task: ProviderTask<SearchResult>;
  private api: Api;
  private request: string;
  readonly subscribe: ProviderTask<SearchResult>["subscribe"];
  readonly getSnapshot: ProviderTask<SearchResult>["getSnapshot"];

  constructor(api: Api, request: string, delay?: () => Promise<void>) {
    this.api = api;
    this.request = request;
    this.task = new ProviderTask(
      api,
      (operation) => {
        if (operation.result?.type !== "release_search" || operation.result.requestId !== request)
          throw new ApiError("invalid_provider_response", 502);
        return operation.result.search;
      },
      delay,
    );
    this.subscribe = this.task.subscribe;
    this.getSnapshot = this.task.getSnapshot;
  }

  clear() {
    this.task.clear();
  }
  search(input: components["schemas"]["ReleaseSearchInput"]) {
    return this.task.start(() => find_releases(this.api, { id: this.request }, input));
  }
  async more(search: string, offset: number) {
    const result = await this.task.start(() =>
      find_more_releases(this.api, { id: this.request }, { searchId: search, offset }),
    );
    if (result && result.id !== search) throw new ApiError("invalid_provider_response", 502);
    return result;
  }
  cancel() {
    return this.task.cancel();
  }
}
