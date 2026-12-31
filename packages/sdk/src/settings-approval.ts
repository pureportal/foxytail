import { ApiError } from "./errors.ts";

export type SettingsApprovalPrompt = () => Promise<boolean>;

const refusals = new Set(["approval_required", "step_up_required"]);
const cancelled = "approval_cancelled";

export function isApprovalCancelled(error: unknown) {
  return error instanceof ApiError && error.code === cancelled;
}

export class SettingsApproval {
  private prompt: SettingsApprovalPrompt | null = null;
  private pending: Promise<boolean> | null = null;

  promptWith(prompt: SettingsApprovalPrompt) {
    this.prompt = prompt;
    return () => {
      if (this.prompt === prompt) this.prompt = null;
    };
  }

  canResolve(error: unknown) {
    return this.prompt !== null && error instanceof ApiError && refusals.has(error.code);
  }

  async confirm() {
    if (!(await this.request())) throw new ApiError(cancelled, 403);
  }

  request(): Promise<boolean> {
    if (!this.prompt) return Promise.resolve(false);
    this.pending ??= this.prompt().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
}
