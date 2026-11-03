import { discoveryResults, type DiscoveredServer } from "@foxytail/sdk";

export class ServerDiscovery {
  private discover: () => Promise<unknown>;
  private stop: () => Promise<void>;
  private generation = 0;
  private listeners = new Set<() => void>();
  private state: {
    searching: boolean;
    cancelling: boolean;
    complete: boolean;
    servers: DiscoveredServer[];
    error: string;
  } = {
    searching: false,
    cancelling: false,
    complete: false,
    servers: [],
    error: "",
  };

  constructor(discover: () => Promise<unknown>, stop: () => Promise<void>) {
    this.discover = discover;
    this.stop = stop;
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(state: typeof this.state) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  async search() {
    if (this.state.searching || this.state.cancelling) return;
    const generation = ++this.generation;
    this.publish({ searching: true, cancelling: false, complete: false, servers: [], error: "" });
    try {
      const { servers, conflicts } = discoveryResults(await this.discover());
      if (generation === this.generation)
        this.publish({
          searching: false,
          cancelling: false,
          complete: servers.length > 0 || conflicts.length === 0,
          servers,
          error: conflicts.length
            ? `Conflicting server identities for ${conflicts.join(", ")}. Enter a URL to verify it.`
            : "",
        });
    } catch (error) {
      if (generation !== this.generation) return;
      const code =
        typeof error === "string"
          ? error
          : error instanceof Error && "code" in error
            ? error.code
            : undefined;
      this.publish({
        searching: false,
        cancelling: false,
        complete: false,
        servers: [],
        error:
          code === "discovery_cancelled"
            ? ""
            : code === "local_network_permission_required"
              ? "Allow local network access in system settings, then try again."
              : "Could not search the local network. Try again or enter a server URL.",
      });
    }
  }

  async cancel() {
    if (this.state.cancelling) return;
    const active = this.state.searching;
    const generation = ++this.generation;
    this.publish({ searching: false, cancelling: active, complete: false, servers: [], error: "" });
    if (!active) return;
    try {
      await this.stop();
      if (generation === this.generation)
        this.publish({
          searching: false,
          cancelling: false,
          complete: false,
          servers: [],
          error: "",
        });
    } catch {
      if (generation === this.generation)
        this.publish({
          searching: false,
          cancelling: false,
          complete: false,
          servers: [],
          error: "Could not stop searching. Try again.",
        });
    }
  }
}
