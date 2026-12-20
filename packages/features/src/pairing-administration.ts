import type { components } from "@foxytail/contracts";
import {
  allPages,
  ApiError,
  get_pairing_policy,
  list_accounts,
  list_pairing_events,
  update_pairing_policy,
  type Api,
} from "@foxytail/sdk";

type Policy = components["schemas"]["PairingPolicy"];
type PairingEvent = components["schemas"]["PairingEvent"];
type Account = components["schemas"]["Account"];
export type PairingPolicyDraft = Omit<Policy, "revision">;

export const pairingEventLabels: Record<PairingEvent["event"], string> = {
  started: "Requested",
  approved: "Approved",
  denied: "Denied",
  issued: "Paired",
  cancelled: "Cancelled",
  expired: "Expired",
};

export function pairingPolicyChanged(current: Policy, draft: PairingPolicyDraft): boolean {
  if (current.enabled !== draft.enabled || current.approvers.mode !== draft.approvers.mode)
    return true;
  if (current.approvers.mode === "all" || draft.approvers.mode === "all") return false;
  const accounts = new Set(draft.approvers.accountIds);
  return (
    current.approvers.accountIds.length !== accounts.size ||
    current.approvers.accountIds.some((account) => !accounts.has(account))
  );
}

interface Snapshot {
  policy: Policy | null;
  accounts: readonly Account[];
  history: PairingEvent[];
  nextCursor: string | null;
  loading: boolean;
  saving: boolean;
  historyLoading: boolean;
  historyVisible: boolean;
}

const initial: Snapshot = {
  policy: null,
  accounts: [],
  history: [],
  nextCursor: null,
  loading: false,
  saving: false,
  historyLoading: false,
  historyVisible: false,
};

export function pairingPolicyConsequence(
  current: Policy,
  draft: PairingPolicyDraft,
): string | null {
  if (!current.enabled) return null;
  if (!draft.enabled) return "Stop new pairing and cancel pending device codes?";
  if (draft.approvers.mode === "all") return null;
  const selected = new Set(draft.approvers.accountIds);
  if (
    current.approvers.mode === "all" ||
    current.approvers.accountIds.some((account) => !selected.has(account))
  )
    return "Cancel pending approvals for accounts outside this list?";
  return null;
}

export class PairingAdministration {
  private parent: Api;
  private api: Api;
  private generation = 0;
  private snapshot: Snapshot = initial;
  private listeners = new Set<() => void>();

  constructor(api: Api) {
    this.parent = api;
    this.api = api.sessionClient();
  }

  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.listeners) listener();
  }

  clear() {
    this.generation++;
    this.api.forgetSession();
    this.snapshot = initial;
    for (const listener of this.listeners) listener();
  }

  async refresh() {
    if (this.snapshot.loading || this.snapshot.saving) return;
    const generation = ++this.generation;
    this.api.forgetSession();
    this.api = this.parent.sessionClient();
    const api = this.api;
    this.publish({ loading: true, historyLoading: false });
    try {
      const [policy, accounts] = await Promise.all([
        get_pairing_policy(api),
        allPages((query) => list_accounts(api, query)),
      ]);
      if (generation !== this.generation) return;
      this.publish({ policy, accounts });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }

  async save(
    draft: PairingPolicyDraft,
    confirm: (consequence: string) => Promise<boolean>,
  ): Promise<boolean> {
    if (this.snapshot.saving || this.snapshot.loading) return false;
    const current = this.snapshot.policy;
    if (!current) throw new Error("Load pairing settings before saving.");
    const approvers =
      draft.approvers.mode === "all"
        ? { mode: "all" as const }
        : { mode: "selected" as const, accountIds: [...draft.approvers.accountIds] };
    if (
      approvers.mode === "selected" &&
      (!approvers.accountIds.length ||
        approvers.accountIds.length > 256 ||
        new Set(approvers.accountIds).size !== approvers.accountIds.length)
    )
      throw new ApiError("invalid_pairing_accounts", 400);
    const change = { enabled: draft.enabled, approvers };
    if (!pairingPolicyChanged(current, change)) return false;
    const generation = this.generation;
    this.publish({ saving: true });
    try {
      const consequence = pairingPolicyConsequence(current, change);
      if (consequence && !(await confirm(consequence))) return false;
      if (generation !== this.generation) return false;
      const policy = await update_pairing_policy(this.api, {
        ...change,
        revision: current.revision,
      });
      if (generation !== this.generation) return false;
      this.publish({ policy });
      return true;
    } catch (error) {
      if (generation === this.generation) throw error;
      return false;
    } finally {
      if (generation === this.generation) this.publish({ saving: false });
    }
  }

  async showHistory(visible: boolean) {
    if (this.snapshot.historyLoading) return;
    this.publish({ historyVisible: visible });
    if (visible && !this.snapshot.history.length) await this.loadHistory(false);
  }

  async loadHistory(append: boolean) {
    if (this.snapshot.historyLoading || this.snapshot.loading || this.snapshot.saving) return;
    const cursor = append ? this.snapshot.nextCursor : null;
    if (append && cursor === null) return;
    const generation = this.generation;
    this.publish({ historyLoading: true });
    try {
      const page = await list_pairing_events(this.api, cursor === null ? {} : { cursor });
      if (generation !== this.generation) return;
      this.publish({
        history: append ? [...this.snapshot.history, ...page.items] : page.items,
        nextCursor: page.nextCursor,
      });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ historyLoading: false });
    }
  }
}
