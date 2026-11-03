import { validateOrigin } from "./server-origin.ts";

export interface DiscoveredServer {
  server_id: string;
  origin: string;
  name: string;
}

export function discoveryResults(value: unknown): {
  servers: DiscoveredServer[];
  conflicts: string[];
} {
  if (!Array.isArray(value) || value.length > 32) throw new Error("invalid_discovery_results");
  const candidates = new Map<string, DiscoveredServer>();
  const conflicts = new Set<string>();
  for (const item of value as unknown[]) {
    if (!item || typeof item !== "object") throw new Error("invalid_discovery_results");
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.server_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(entry.server_id) ||
      entry.server_id === "00000000-0000-0000-0000-000000000000" ||
      typeof entry.origin !== "string" ||
      entry.origin.length > 240 ||
      validateOrigin(entry.origin) !== entry.origin ||
      typeof entry.name !== "string" ||
      !entry.name ||
      entry.name !== entry.name.trim() ||
      entry.name.length > 80 ||
      entry.name.split("").some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || (code >= 127 && code <= 159);
      }) ||
      /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(entry.name)
    )
      throw new Error("invalid_discovery_results");
    const previous = candidates.get(entry.origin);
    if (previous && previous.server_id !== entry.server_id) {
      candidates.delete(entry.origin);
      conflicts.add(entry.origin);
    }
    if (conflicts.has(entry.origin)) continue;
    candidates.set(entry.origin, {
      server_id: entry.server_id,
      origin: entry.origin,
      name: entry.name,
    });
  }
  return {
    servers: [...candidates.values()].sort((left, right) =>
      left.origin.localeCompare(right.origin),
    ),
    conflicts: [...conflicts].sort(),
  };
}
