import type { components } from "@foxytail/contracts";
import { Api, ApiError, integrations_test } from "@foxytail/sdk";
import { ProviderTask } from "./provider-task.ts";

export type IntegrationDiagnostic = components["schemas"]["Diagnostic"];

export class IntegrationCheck {
  private task: ProviderTask<IntegrationDiagnostic>;
  private api: Api;
  private integration: string;
  readonly subscribe: ProviderTask<IntegrationDiagnostic>["subscribe"];
  readonly getSnapshot: ProviderTask<IntegrationDiagnostic>["getSnapshot"];

  constructor(api: Api, integration: string, provider: string, delay?: () => Promise<void>) {
    this.api = api;
    this.integration = integration;
    this.task = new ProviderTask(
      api,
      (operation) => {
        if (
          operation.result?.type !== "diagnostic" ||
          operation.result.diagnostic.provider !== provider
        )
          throw new ApiError("invalid_provider_response", 502);
        return operation.result.diagnostic;
      },
      delay,
    );
    this.subscribe = this.task.subscribe;
    this.getSnapshot = this.task.getSnapshot;
  }

  clear() {
    this.task.clear();
  }
  test() {
    return this.task.start(() => integrations_test(this.api, { id: this.integration }));
  }
  cancel() {
    return this.task.cancel();
  }
}
