import { Api, ApiError, pairingCredential } from "@foxytail/sdk";
import type { PairingChallenge } from "@foxytail/contracts";

export interface DeviceAuthorization {
  serverId: string;
  token: string;
}

export interface DevicePairingState {
  phase:
    | "idle"
    | "waiting"
    | "connecting"
    | "saving"
    | "retry"
    | "cancelling"
    | "cancel_retry"
    | "cancelled"
    | "complete"
    | "denied"
    | "expired"
    | "failed";
  error: unknown | null;
}

interface Attempt {
  api: Api;
  challenge: PairingChallenge;
  complete: (authorization: DeviceAuthorization, beginSave: () => boolean) => Promise<void>;
  current: () => boolean;
  authorization: DeviceAuthorization | null;
  committing: boolean;
  retired: boolean;
  cancellation: Promise<void> | null;
}

export class DevicePairing {
  private attempt: Attempt | null = null;
  private state: DevicePairingState = { phase: "idle", error: null };
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private wake: (() => void) | null = null;

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(state: DevicePairingState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private current(attempt: Attempt) {
    return this.attempt === attempt && !attempt.retired && attempt.current();
  }

  clear() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const wake = this.wake;
    this.wake = null;
    if (this.attempt) this.attempt.authorization = null;
    this.attempt = null;
    wake?.();
    this.publish({ phase: "idle", error: null });
  }

  start(
    api: Api,
    challenge: PairingChallenge,
    complete: Attempt["complete"],
    current: () => boolean,
  ) {
    this.clear();
    const attempt: Attempt = {
      api,
      challenge,
      complete,
      current,
      authorization: null,
      committing: false,
      retired: false,
      cancellation: null,
    };
    this.attempt = attempt;
    this.publish({ phase: "waiting", error: null });
    void this.poll(attempt);
  }

  private pause(attempt: Attempt, milliseconds: number) {
    return new Promise<void>((resolve) => {
      this.wake = resolve;
      this.timer = setTimeout(() => {
        if (this.attempt === attempt) {
          this.timer = null;
          this.wake = null;
        }
        resolve();
      }, milliseconds);
    });
  }

  private async poll(attempt: Attempt) {
    let interval = attempt.challenge.interval * 1000;
    let delay = interval;
    while (this.current(attempt)) {
      await this.pause(attempt, delay);
      if (!this.current(attempt)) return;
      let result: unknown;
      try {
        result = await attempt.api.request<unknown>("/api/v1/auth/device/poll", "POST", {
          device_code: attempt.challenge.device_code,
        });
      } catch (error) {
        if (!this.current(attempt)) return;
        if (error instanceof ApiError && error.code === "slow_down") {
          interval += 5000;
          delay = interval;
          this.publish({ phase: "waiting", error: null });
          continue;
        }
        if (
          error instanceof TypeError ||
          (error instanceof ApiError && (error.status >= 500 || error.status === 429))
        ) {
          delay = Math.max(interval, Math.min(delay * 2, 60000));
          this.publish({ phase: "waiting", error });
          continue;
        }
        const expired =
          error instanceof ApiError &&
          (error.code === "expired_token" || error.code === "invalid_device_code");
        this.publish({
          phase: expired ? "expired" : "failed",
          error: expired
            ? new Error("Device code expired. Connect again to get a new code.")
            : error,
        });
        return;
      }
      if (!this.current(attempt)) return;
      if (result && typeof result === "object" && "status" in result) {
        if (result.status === "pending") {
          delay = interval;
          this.publish({ phase: "waiting", error: null });
          continue;
        }
        if (result.status === "denied" || result.status === "cancelled") {
          this.publish({
            phase: result.status,
            error: new Error(
              result.status === "cancelled"
                ? "Pairing was cancelled. Connect again to request access."
                : "Device was denied. Connect again to request access.",
            ),
          });
          return;
        }
        if (
          result.status === "approved" &&
          "server_id" in result &&
          result.server_id === attempt.challenge.server_id &&
          "access_token" in result &&
          typeof result.access_token === "string" &&
          /^[a-f0-9]{64}$/.test(result.access_token)
        ) {
          try {
            attempt.authorization = {
              serverId: result.server_id,
              token: JSON.stringify(pairingCredential(result, attempt.challenge.server_id)),
            };
          } catch (error) {
            this.publish({ phase: "failed", error });
            return;
          }
          await this.commit(attempt);
          return;
        }
      }
      this.publish({
        phase: "failed",
        error: new Error("The server returned an invalid device authorization response."),
      });
      return;
    }
  }

  private async commit(attempt: Attempt) {
    if (!this.current(attempt) || !attempt.authorization || attempt.committing) return;
    attempt.committing = true;
    this.publish({ phase: "connecting", error: null });
    try {
      await attempt.complete(attempt.authorization, () => {
        if (!this.current(attempt) || !attempt.committing || this.state.phase !== "connecting")
          return false;
        this.publish({ phase: "saving", error: null });
        return true;
      });
      if (!this.current(attempt)) return;
      attempt.authorization = null;
      this.publish({ phase: "complete", error: null });
    } catch (error) {
      if (this.current(attempt)) {
        const rejected =
          error instanceof ApiError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 429;
        if (rejected) attempt.authorization = null;
        this.publish({ phase: rejected ? "failed" : "retry", error });
      }
    } finally {
      attempt.committing = false;
    }
  }

  async retry() {
    if (this.attempt && this.state.phase === "retry") await this.commit(this.attempt);
  }

  cancel(): Promise<void> {
    const attempt = this.attempt;
    if (!attempt || this.state.phase === "complete") return Promise.resolve();
    if (this.state.phase === "saving")
      return Promise.reject(new Error("Wait for the credential to finish saving."));
    if (attempt.cancellation) return attempt.cancellation;
    this.clear();
    attempt.retired = true;
    this.attempt = attempt;
    attempt.api.forgetSession();
    this.publish({ phase: "cancelling", error: null });
    attempt.cancellation = attempt.api
      .request<void>(
        "/api/v1/auth/device/cancel",
        "POST",
        {
          device_code: attempt.challenge.device_code,
        },
        { keepalive: true },
      )
      .then(() => {
        if (this.attempt !== attempt) return;
        this.clear();
        this.publish({ phase: "cancelled", error: null });
      })
      .catch((error: unknown) => {
        if (this.attempt === attempt) this.publish({ phase: "cancel_retry", error });
        throw error;
      })
      .finally(() => {
        attempt.cancellation = null;
      });
    return attempt.cancellation;
  }
}
