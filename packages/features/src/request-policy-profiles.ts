import type { RequestPolicyProfile } from "@foxytail/contracts";
import { requests_policy_profiles, type Api } from "@foxytail/sdk";

interface Snapshot {
  items: RequestPolicyProfile[];
  selected: RequestPolicyProfile;
  search: string;
  query: string;
  loading: boolean;
  nextCursor: string | null;
  hasPrevious: boolean;
}

export function requestPolicyProfileLabel(profile: RequestPolicyProfile): string {
  return profile.name === profile.account_name
    ? profile.name
    : `${profile.account_name} / ${profile.name}`;
}

export class RequestPolicyProfiles {
  private parent: Api;
  private api: Api;
  private own: RequestPolicyProfile;
  private state: Snapshot;
  private generation = 0;
  private pages: (string | undefined)[] = [undefined];
  private listeners = new Set<() => void>();

  constructor(api: Api, own: RequestPolicyProfile) {
    this.parent = api;
    this.api = api.sessionClient();
    this.own = { ...own };
    this.state = {
      items: [],
      selected: this.own,
      search: "",
      query: "",
      loading: false,
      nextCursor: null,
      hasPrevious: false,
    };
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
    this.api.forgetSession();
    this.pages = [undefined];
    this.publish({
      items: [],
      selected: this.own,
      search: "",
      query: "",
      loading: false,
      nextCursor: null,
      hasPrevious: false,
    });
  }

  async refresh() {
    if (this.state.loading) return;
    this.api.forgetSession();
    this.api = this.parent.sessionClient();
    await this.read(this.state.query, [undefined]);
  }

  private async read(query: string, pages: (string | undefined)[]) {
    const generation = ++this.generation;
    this.publish({ loading: true });
    try {
      const page = await requests_policy_profiles(this.api, {
        query,
        cursor: pages.at(-1),
        limit: 50,
      });
      if (generation !== this.generation) return;
      this.pages = pages;
      this.publish({
        items: page.items,
        query,
        nextCursor: page.next_cursor ?? null,
        hasPrevious: pages.length > 1,
      });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }

  setSearch(search: string) {
    this.publish({ search });
  }
  search() {
    return this.read(this.state.search.trim(), [undefined]);
  }

  next() {
    if (this.state.loading || !this.state.nextCursor) return Promise.resolve();
    return this.read(this.state.query, [...this.pages, this.state.nextCursor]);
  }

  previous() {
    if (this.state.loading || this.pages.length < 2) return Promise.resolve();
    return this.read(this.state.query, this.pages.slice(0, -1));
  }

  select(id: string) {
    if (id === this.state.selected.id) return;
    const selected = this.state.items.find((profile) => profile.id === id);
    if (!selected) throw new Error("Refresh profiles before selecting this profile.");
    this.publish({ selected });
  }
}
