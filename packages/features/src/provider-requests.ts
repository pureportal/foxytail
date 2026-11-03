import type {
  ProviderRequestInput,
  ProviderSearchInput,
  RequestCreated,
  SearchPage,
} from "@foxytail/contracts";
import {
  Api,
  metadata_search_start,
  provider_operation_cancel,
  request_from_provider,
} from "@foxytail/sdk";
import { waitForProviderOperation } from "./provider-operations.ts";

export class ProviderRequests {
  private generation = 0;
  private operation: string | null = null;
  private listeners = new Set<() => void>();
  private snapshot: {
    page: SearchPage | null;
    searching: boolean;
    requesting: boolean;
    cancelling: boolean;
  } = { page: null, searching: false, requesting: false, cancelling: false };
  private api: Api;
  private delay: () => Promise<void>;
  constructor(
    api: Api,
    delay: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 500)),
  ) {
    this.api = api;
    this.delay = delay;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;
  private publish(next: typeof this.snapshot) {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
  clear() {
    this.generation += 1;
    this.operation = null;
    this.publish({ page: null, searching: false, requesting: false, cancelling: false });
  }
  async search(input: ProviderSearchInput): Promise<void> {
    const generation = ++this.generation;
    this.operation = null;
    this.publish({ page: null, searching: true, requesting: false, cancelling: false });
    try {
      const started = await metadata_search_start(this.api, input);
      if (generation !== this.generation) return;
      this.operation = started.id;
      const result = await waitForProviderOperation(
        this.api,
        started.id,
        () => generation === this.generation,
        this.delay,
      );
      if (generation !== this.generation) return;
      if (result?.result?.type === "search")
        this.publish({ ...this.snapshot, page: result.result.page });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) {
        this.operation = null;
        this.publish({ ...this.snapshot, searching: false });
      }
    }
  }
  async request(input: ProviderRequestInput): Promise<RequestCreated | null> {
    const generation = ++this.generation;
    this.operation = null;
    this.publish({ ...this.snapshot, searching: false, requesting: true, cancelling: false });
    try {
      const started = await request_from_provider(this.api, input);
      if (generation !== this.generation) return null;
      this.operation = started.id;
      const result = await waitForProviderOperation(
        this.api,
        started.id,
        () => generation === this.generation,
        this.delay,
      );
      if (generation !== this.generation) return null;
      if (result?.result?.type === "request") return result.result.request;
      return null;
    } catch (error) {
      if (generation === this.generation) throw error;
      return null;
    } finally {
      if (generation === this.generation) {
        this.operation = null;
        this.publish({ ...this.snapshot, requesting: false });
      }
    }
  }
  async cancel(): Promise<void> {
    const operation = this.operation;
    if (!operation) return;
    this.generation += 1;
    this.operation = null;
    this.publish({ ...this.snapshot, searching: false, requesting: false, cancelling: true });
    try {
      await provider_operation_cancel(this.api, { id: operation });
    } finally {
      this.publish({ ...this.snapshot, cancelling: false });
    }
  }
}
