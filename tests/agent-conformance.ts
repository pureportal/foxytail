import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ToolSnapshot } from "@pureportal/catalog";
import {
  createContext,
  exportSnapshot,
  formatResults,
  runConformance,
  type ConformanceTarget,
  type UserSlot,
} from "@pureportal/conformance";

type ConsentRequest = Parameters<NonNullable<ConformanceTarget["consent"]>>[0];
type ConsentDetails = { state: string; location?: string; csrf?: string };

const SNAPSHOT = new URL("../openapi/foxytail.tools.json", import.meta.url);
const REQUEST_TIMEOUT_MS = 60_000;

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const origin = new URL(setting("FOXYTAIL_CONFORMANCE_URL")).origin;
const cookies: Record<UserSlot, string> = {
  first: setting("FOXYTAIL_CONFORMANCE_COOKIE"),
  second: setting("FOXYTAIL_CONFORMANCE_SECOND_COOKIE"),
};

function send(request: Request | URL, init: RequestInit = {}): Promise<Response> {
  return fetch(request, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

async function consent({ location, user, scopes }: ConsentRequest): Promise<URL> {
  const request = location.searchParams.get("request") ?? "";
  const cookie = cookies[user];
  const details = await send(
    new URL(`/oauth/consent/details?${new URLSearchParams({ request })}`, origin),
    { headers: { cookie } },
  );
  if (details.status !== 200) throw new Error(`The consent details returned ${details.status}`);
  const pending = (await details.json()) as ConsentDetails;
  if (pending.state === "redirect" && pending.location) return new URL(pending.location, origin);
  if (pending.state !== "ready" || !pending.csrf)
    throw new Error(`The consent request is ${pending.state}`);
  const decided = await send(new URL("/oauth/consent", origin), {
    method: "POST",
    redirect: "manual",
    headers: { cookie, origin, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams([
      ["request", request],
      ["csrf", pending.csrf],
      ["decision", "allow"],
      ...scopes.map((scope) => ["scope", scope]),
    ]),
  });
  const next = decided.headers.get("location");
  if (decided.status < 300 || decided.status > 399 || !next)
    throw new Error(`The consent decision returned ${decided.status}`);
  return new URL(next, origin);
}

async function clientDocuments(): Promise<NonNullable<ConformanceTarget["clientMetadata"]>> {
  const server = createServer((request, response) => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const document = (clientId: string) => ({
      client_id: clientId,
      client_name: "Conformance client",
      redirect_uris: [`${base}/oauth/callback`],
      token_endpoint_auth_method: "none",
    });
    const documents: Record<string, object> = {
      "/oauth/client.json": document(`${base}/oauth/client.json`),
      "/oauth/mismatched.json": document(`${base}/oauth/other.json`),
    };
    const body = documents[request.url ?? ""];
    response.writeHead(body ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify(body ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { valid: `${base}/oauth/client.json`, mismatched: `${base}/oauth/mismatched.json` };
}

const target: ConformanceTarget = {
  url: origin,
  slug: "foxytail",
  title: "Foxytail",
  signIn: async (user) => cookies[user],
  consent,
  personalAccessToken: async () => setting("FOXYTAIL_CONFORMANCE_PAT"),
};

if (process.env.FOXYTAIL_CONFORMANCE_EXPORT === "true") {
  const context = { ...createContext(target), writeToken: target.personalAccessToken };
  await writeFile(SNAPSHOT, `${JSON.stringify(await exportSnapshot(context), null, 2)}\n`);
} else {
  const snapshot = JSON.parse(await readFile(SNAPSHOT, "utf8")) as ToolSnapshot;
  const results = await runConformance({
    ...target,
    snapshot,
    clientMetadata: await clientDocuments(),
  });
  console.log(formatResults(results));
  process.exit(results.some((result) => result.status === "failed") ? 1 : 0);
}
