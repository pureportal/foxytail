import {
  cancel_device_invitation,
  create_device_invitation,
  get_device_invitation,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";

type DeviceInvitationLink = components["schemas"]["Invitation"];
type DeviceInvitationReview = components["schemas"]["InvitationReview"];

export const deviceInvitationStatusLabels: Record<
  components["schemas"]["InvitationStatus"],
  string
> = {
  pending: "Waiting for device",
  claimed: "Review device",
  approved: "Waiting for connection",
  consumed: "Device connected",
  denied: "Device denied",
  cancelled: "Invitation cancelled",
  expired: "Invitation expired",
};

interface Snapshot {
  invitation: DeviceInvitationLink | null;
  review: DeviceInvitationReview | null;
  busy: boolean;
  error: unknown | null;
}

export class DeviceInvitations {
  private state: Snapshot = { invitation: null, review: null, busy: false, error: null };
  private generation = 0;
  private reading = false;
  private listeners = new Set<() => void>();
  private api: Api;

  constructor(api: Api) {
    this.api = api;
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(change: Partial<Snapshot>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  clear() {
    this.generation++;
    this.reading = false;
    this.publish({ invitation: null, review: null, busy: false, error: null });
  }

  async create() {
    if (this.state.busy || this.state.invitation) return;
    const generation = ++this.generation;
    this.publish({ busy: true, error: null });
    try {
      const invitation = await create_device_invitation(this.api);
      if (generation !== this.generation) return;
      this.publish({ invitation, review: null });
    } catch (error) {
      if (generation === this.generation) this.publish({ error });
    } finally {
      if (generation === this.generation) this.publish({ busy: false });
    }
  }

  async refresh() {
    const invitation = this.state.invitation;
    if (!invitation || this.state.busy || this.reading) return;
    const generation = this.generation;
    this.reading = true;
    try {
      const review = await get_device_invitation(this.api, { id: invitation.id });
      if (generation === this.generation) this.publish({ review, error: null });
    } catch (error) {
      if (generation === this.generation) this.publish({ error });
    } finally {
      if (generation === this.generation) this.reading = false;
    }
  }

  async cancel() {
    const invitation = this.state.invitation;
    if (!invitation || this.state.busy) return;
    const generation = ++this.generation;
    this.reading = false;
    this.publish({ busy: true, error: null });
    try {
      await cancel_device_invitation(this.api, { id: invitation.id });
      if (generation === this.generation) this.clear();
    } catch (error) {
      if (generation === this.generation) this.publish({ error, busy: false });
    }
  }
}
