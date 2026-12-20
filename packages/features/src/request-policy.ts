import type { RequestPolicy } from "@foxytail/contracts";
import { ApiError, get_request_policy, update_request_policy, type Api } from "@foxytail/sdk";

interface Snapshot {
  policy: RequestPolicy | null;
  unlimited: boolean;
  limit: string;
  autoApprove: boolean;
  loading: boolean;
  saving: boolean;
  dirty: boolean;
  canSave: boolean;
}

const initial: Snapshot = {
  policy: null,
  unlimited: true,
  limit: "",
  autoApprove: false,
  loading: false,
  saving: false,
  dirty: false,
  canSave: false,
};

function draftLimit(state: Snapshot): number | null | undefined {
  if (state.unlimited) return null;
  if (!state.limit.trim()) return undefined;
  const value = Number(state.limit);
  return Number.isInteger(value) && value >= 0 && value <= 10000 ? value : undefined;
}

export class RequestPolicyEditor {
  private api: Api;
  private generation = 0;
  private state: Snapshot = initial;
  private listeners = new Set<() => void>();
  private parent: Api;
  private profile: string;
  private protectedRequests: boolean;

  constructor(parent: Api, profile: string, protectedRequests: boolean) {
    this.parent = parent;
    this.profile = profile;
    this.protectedRequests = protectedRequests;
    this.api = parent.sessionClient();
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(change: Partial<Snapshot>) {
    const state = { ...this.state, ...change };
    const value = draftLimit(state);
    state.dirty =
      !!state.policy &&
      (value !== state.policy.dailyLimit || state.autoApprove !== state.policy.autoApprove);
    state.canSave = state.dirty && value !== undefined && !state.loading && !state.saving;
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  setUnlimited(unlimited: boolean) {
    this.publish({ unlimited });
  }
  setLimit(limit: string) {
    this.publish({ limit });
  }
  setAutoApprove(autoApprove: boolean) {
    this.publish({ autoApprove });
  }

  clear() {
    this.generation++;
    this.api.forgetSession();
    this.state = initial;
    for (const listener of this.listeners) listener();
  }

  async refresh() {
    if (this.state.loading || this.state.saving) return;
    const generation = ++this.generation;
    this.api.forgetSession();
    this.api = this.parent.sessionClient();
    this.publish({ loading: true });
    try {
      const policy = await get_request_policy(
        this.api,
        { profileId: this.profile },
        { protected: this.protectedRequests },
      );
      if (generation !== this.generation) return;
      this.publish({
        policy,
        unlimited: policy.dailyLimit == null,
        limit: policy.dailyLimit?.toString() ?? "",
        autoApprove: policy.autoApprove,
      });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }

  async save() {
    if (this.state.loading || this.state.saving) return false;
    const policy = this.state.policy;
    const limit = draftLimit(this.state);
    if (!policy || limit === undefined) throw new ApiError("invalid_request_quota", 400);
    if (limit === policy.dailyLimit && this.state.autoApprove === policy.autoApprove) return false;
    const generation = this.generation;
    this.publish({ saving: true });
    try {
      const saved = await update_request_policy(
        this.api,
        { profileId: this.profile },
        { revision: policy.revision, dailyLimit: limit, autoApprove: this.state.autoApprove },
        { protected: this.protectedRequests },
      );
      if (generation !== this.generation) return false;
      this.publish({
        policy: saved,
        unlimited: saved.dailyLimit == null,
        limit: saved.dailyLimit?.toString() ?? "",
        autoApprove: saved.autoApprove,
      });
      return true;
    } catch (error) {
      if (generation === this.generation) throw error;
      return false;
    } finally {
      if (generation === this.generation) this.publish({ saving: false });
    }
  }
}
