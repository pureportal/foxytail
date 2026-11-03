import { createHash } from "node:crypto";
import type { Client } from "pg";

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
        .map(([key, child]) => [key, ordered(child)]),
    );
  return value;
}

export async function providerCacheSignature(
  database: Pick<Client, "query">,
  schema: string,
  id: string,
): Promise<string> {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) throw new Error("Invalid fixture schema");
  const result = await database.query<{
    kind: string;
    base_url: string;
    encrypted_secret: string;
    options: unknown;
  }>(
    `SELECT kind,base_url,encrypted_secret,options FROM "${schema}".integrations WHERE id=$1 AND enabled`,
    [id],
  );
  const integration = result.rows[0];
  if (!integration) throw new Error("Missing fixture integration");
  return createHash("sha256")
    .update(
      JSON.stringify([
        integration.kind,
        integration.base_url,
        integration.encrypted_secret,
        ordered(integration.options),
      ]),
    )
    .digest("hex");
}
