import type { Transport } from "./index.ts";
import { ApiError } from "./errors.ts";

export class BrowserSession {
  private renewals = 0;
  private flight: Promise<void> | null = null;
  private origin: string;
  private transport: Transport;

  constructor(origin: string, transport: Transport) {
    this.origin = origin;
    this.transport = transport;
  }

  get epoch() {
    return this.renewals;
  }

  pending() {
    return this.flight?.catch(() => undefined);
  }

  async refresh(epoch: number) {
    if (epoch !== this.renewals) return;
    this.flight ??= this.exchange().finally(() => {
      this.flight = null;
    });
    await this.flight;
  }

  private async exchange() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await this.transport(`${this.origin}/api/v1/auth/refresh`, {
        method: "POST",
        credentials: "include",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      });
      if (response.ok) {
        this.renewals++;
        return;
      }
      const value = await response.json().catch(() => null);
      throw new ApiError(
        value && typeof value === "object" && "error" in value
          ? String(value.error)
          : "request_failed",
        response.status,
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
