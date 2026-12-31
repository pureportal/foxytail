import type { DiscoverItem } from "@foxytail/contracts";

export function discoverKey(item: Pick<DiscoverItem, "entity" | "id">) {
  return `${item.entity}:${item.id}`;
}

export class RequestedTitles {
  private keys: ReadonlySet<string> = new Set();
  private listeners = new Set<() => void>();

  getSnapshot = () => this.keys;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  add(item: DiscoverItem) {
    this.keys = new Set([...this.keys, discoverKey(item)]);
    this.listeners.forEach((listener) => listener());
  }
}
