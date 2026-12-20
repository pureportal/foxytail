import type { Job } from "@foxytail/contracts";
import { Api, ApiError, get_job, cancel_job } from "@foxytail/sdk";
import { waitForProviderOperation } from "./provider-operations.ts";

export class ProviderTask<T> {
  private generation = 0;
  private started: Promise<{ id: string }> | null = null;
  private listeners = new Set<() => void>();
  private snapshot = { running: false, cancelling: false };
  private api: Api;
  private accept: (operation: Job) => T;
  private delay: () => Promise<void>;

  constructor(
    api: Api,
    accept: (operation: Job) => T,
    delay: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 500)),
  ) {
    this.api = api;
    this.accept = accept;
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
    this.started = null;
    this.publish({ running: false, cancelling: false });
  }
  async start(enqueue: () => Promise<{ id: string }>): Promise<T | null> {
    if (this.snapshot.running || this.snapshot.cancelling) return null;
    const generation = ++this.generation;
    this.publish({ running: true, cancelling: false });
    const started = enqueue();
    this.started = started;
    try {
      const { id } = await started;
      if (generation !== this.generation) return null;
      const result = await waitForProviderOperation(
        this.api,
        id,
        () => generation === this.generation,
        this.delay,
      );
      if (generation !== this.generation) return null;
      return result ? this.accept(result) : null;
    } catch (error) {
      if (generation === this.generation) throw error;
      return null;
    } finally {
      if (generation === this.generation) {
        this.started = null;
        this.publish({ running: false, cancelling: false });
      }
    }
  }
  async cancel(): Promise<T | null> {
    const started = this.started;
    if (!started || this.snapshot.cancelling) return null;
    const generation = ++this.generation;
    this.publish({ running: true, cancelling: true });
    let queued = false;
    let finished = false;
    try {
      const { id } = await started;
      if (generation !== this.generation) return null;
      queued = true;
      try {
        await cancel_job(this.api, { id });
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "operation_finished") throw error;
        const result = await get_job(this.api, { id });
        if (generation !== this.generation) return null;
        finished = true;
        if (result.status === "failed")
          throw new ApiError(result.error?.reason ?? "provider_operation_failed", 502);
        return result.status === "completed" ? this.accept(result) : null;
      }
      finished = true;
      return null;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) finished = true;
      if (generation === this.generation) throw error;
      return null;
    } finally {
      if (generation === this.generation) {
        const retry = queued && !finished;
        if (!retry) this.started = null;
        this.publish({ running: retry, cancelling: false });
      }
    }
  }
}
